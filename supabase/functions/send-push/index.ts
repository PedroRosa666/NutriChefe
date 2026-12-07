/** Supabase Edge Function: send-push
 *
 * Chamada pelo banco (gatilho trg_dispatch_push, via pg_net) com { notification_id } quando um
 * aviso é criado. Marca o aviso como enviado (claim_push: só uma vez, só avisos recentes e não lidos)
 * e manda a notificação para todos os aparelhos inscritos da pessoa. Inscrições que não existem
 * mais (404/410) são apagadas.
 *
 * Segredos: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT (ex.: mailto:contato@...).
 * Segredo do disparo: fica só no Vault do banco (nome push_webhook_secret). O gatilho manda o valor
 * no cabeçalho x-push-secret e esta função lê o mesmo valor pelo banco (push_webhook_secret(), só
 * service_role). Sem o segredo gravado, aceita qualquer chamada, como antes.
 * Publicar com: supabase functions deploy send-push --no-verify-jwt
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.3";
import webpush from "npm:web-push@3.6.7";

type Data = {
  name?: string;
  client_id?: string;
  item?: string;
  status?: "approved" | "rejected" | "accepted" | "declined" | "proposed" | "unavailable";
  first_visit?: boolean;
  offered?: boolean;
  title?: string;
  new?: boolean;
  preview?: string;
  from_nutritionist?: boolean;
  starts_at?: string;
  rescheduled?: boolean;
  from_request?: boolean;
  crn?: string;
  approved?: boolean;
  reason?: string;
  body?: string;
  updated?: boolean;
  guidance?: boolean;
  proposed_starts_at?: string;
};

// Data da consulta no horário de Brasília (ex.: "qui., 23/10, 14:30").
const when = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
      })
    : "";

// Mesmos textos do sino do app (src/lib/i18n/translations.ts, notifications), em português.
function message(kind: string, d: Data, recipient: string): { title: string; body: string; url: string } {
  const name = d.name || "Alguém";
  const item = (d.item ?? "").split(" — ")[0];
  const patientUrl = d.client_id ? `/perfil?tab=patients&paciente=${d.client_id}` : "/perfil?tab=patients";
  // Consultas: o paciente vê no painel; o nutricionista, no detalhe do paciente.
  const appointmentUrl = d.client_id && d.client_id !== recipient ? patientUrl : "/perfil";
  switch (kind) {
    case "swap_requested":
      return { title: "Pedido de troca", body: `${name} pediu para trocar "${item}"`, url: patientUrl };
    case "swap_answered":
      return {
        title: "Troca respondida",
        body:
          d.status === "approved"
            ? `${name} aprovou sua troca de "${item}"`
            : d.offered
            ? `${name} recusou sua troca de "${item}" e colocou outra opção no plano`
            : `${name} recusou sua troca de "${item}"`,
        url: "/perfil?tab=plan",
      };
    case "patient_joined":
      return { title: "Novo paciente", body: `${name} aceitou seu convite e agora é seu paciente`, url: patientUrl };
    case "link_ended":
      return { title: "Acompanhamento encerrado", body: `${name} encerrou o acompanhamento`, url: "/perfil" };
    case "plan_updated":
      return {
        title: d.new ? "Plano alimentar novo" : "Plano alimentar atualizado",
        body: d.new ? `${name} criou um plano alimentar para você: ${d.title ?? ""}` : `${name} atualizou seu plano alimentar: ${d.title ?? ""}`,
        url: "/perfil?tab=plan",
      };
    case "appointment_scheduled":
      return {
        title: d.from_request ? "Consulta confirmada" : d.rescheduled ? "Consulta remarcada" : "Consulta marcada",
        body: d.from_request
          ? `${name} confirmou sua consulta: ${when(d.starts_at)}`
          : d.rescheduled ? `${name} remarcou sua consulta para ${when(d.starts_at)}` : `${name} marcou uma consulta: ${when(d.starts_at)}`,
        url: appointmentUrl,
      };
    case "appointment_canceled":
      return { title: "Consulta cancelada", body: `${name} cancelou a consulta de ${when(d.starts_at)}`, url: appointmentUrl };
    case "appointment_reminder":
      return { title: "Lembrete de consulta", body: `Consulta com ${name} em ${when(d.starts_at)}`, url: appointmentUrl };
    case "plan_item_removed":
      return d.client_id
        ? { title: "Item removido de um plano", body: `"${d.item ?? ""}" saiu do plano de ${name}: foi apagado do catálogo`, url: patientUrl }
        : { title: "Item removido do seu plano", body: `"${d.item ?? ""}" foi apagado do catálogo e saiu do plano "${d.title ?? ""}"`, url: "/perfil?tab=plan" };
    case "announcement":
      return { title: d.title || "NutriChef", body: d.body ?? "", url: "/" };
    case "verification_requested":
      return { title: "CRN para conferir", body: `${name} (${d.crn ?? ""}) enviou os documentos`, url: "/admin?tab=crn" };
    case "verification_reviewed":
      return d.approved
        ? { title: "CRN verificado", body: "Seu CRN foi verificado. Você já pode convidar pacientes.", url: "/perfil" }
        : { title: "Verificação do CRN", body: `Não aprovada: ${d.reason ?? ""}`, url: "/perfil" };
    case "message":
      return {
        title: name,
        body: d.preview ?? "Nova mensagem",
        url: d.from_nutritionist || !d.client_id ? "/perfil?tab=messages" : `/perfil?tab=messages&com=${d.client_id}`,
      };
    case "anamnesis_submitted":
      return { title: "Anamnese recebida", body: `${name} enviou a anamnese`, url: d.client_id ? `${patientUrl}&ver=anamnesis` : patientUrl };
    case "anamnesis_reviewed":
      return { title: "Anamnese revisada", body: `${name} revisou sua anamnese`, url: "/anamnese" };
    case "care_note_shared":
      return { title: "Nova orientação", body: `${name} deixou uma orientação para você`, url: "/evolucao" };
    case "checkin_available":
      return { title: "Check-in disponível", body: `${name} pediu um check-in. Responda quando puder.`, url: "/checkin" };
    case "checkin_reminder":
      return { title: "Lembrete de check-in", body: "Hoje é o último dia para responder o check-in.", url: "/checkin" };
    case "checkin_submitted":
      return {
        title: d.updated ? "Check-in atualizado" : "Check-in recebido",
        body: d.updated ? `${name} corrigiu o check-in` : `${name} respondeu o check-in`,
        url: d.client_id ? `${patientUrl}&ver=checkins` : patientUrl,
      };
    case "checkin_reviewed":
      return {
        title: "Check-in revisado",
        body: d.guidance ? `${name} revisou seu check-in e deixou uma orientação` : `${name} revisou seu check-in`,
        url: "/checkin",
      };
    case "appointment_requested":
      // Primeira consulta: a pessoa ainda não é paciente (a ficha não abre), então o link leva à Agenda.
      if (d.first_visit) {
        return { title: "Pedido de primeira consulta", body: `${name} pediu uma primeira consulta: ${when(d.starts_at)}`, url: "/perfil?tab=agenda" };
      }
      return { title: "Pedido de consulta", body: `${name} pediu uma consulta: ${when(d.starts_at)}`, url: d.client_id ? `${patientUrl}&ver=appointments` : patientUrl };
    case "appointment_request_answered":
      if (d.status === "unavailable") {
        return { title: "Pedido de consulta encerrado", body: `${name} não está recebendo consultas agora. Procure outro nutricionista.`, url: "/nutricionistas" };
      }
      return { title: "Pedido de consulta recusado", body: `${name} não pôde aceitar a consulta de ${when(d.starts_at)}. Escolha outro horário.`, url: "/perfil#pedir-consulta" };
    case "reschedule_requested":
      return { title: "Pedido de remarcação", body: `${name} pediu para remarcar a consulta de ${when(d.starts_at)}`, url: d.client_id ? `${patientUrl}&ver=appointments` : patientUrl };
    case "reschedule_answered":
      if (d.status === "proposed") {
        return { title: "Novo horário proposto", body: `${name} propôs ${when(d.proposed_starts_at)}. Confirme no app.`, url: "/perfil" };
      }
      if (d.status === "accepted") {
        return { title: "Remarcação confirmada", body: `${name} confirmou a consulta para ${when(d.starts_at)}`, url: d.client_id ? `${patientUrl}&ver=appointments` : patientUrl };
      }
      return d.client_id && d.client_id !== recipient
        ? { title: "Horário proposto recusado", body: `${name} manteve a consulta de ${when(d.starts_at)}`, url: `${patientUrl}&ver=appointments` }
        : { title: "Remarcação recusada", body: `${name} manteve a consulta de ${when(d.starts_at)}`, url: "/perfil" };
    case "goals_updated":
      return { title: "Metas atualizadas", body: `${name} definiu novas metas diárias para você`, url: "/perfil?tab=nutrition" };
    default:
      return { title: "NutriChef", body: "Você tem um aviso novo.", url: "/perfil" };
  }
}

// Serviços de notificação dos navegadores (igual à função save_push_subscription do banco).
const PUSH_ENDPOINT =
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)\//;

// Comparação sem atalho, para o tempo de resposta não revelar o valor.
function sameSecret(given: string | null, expected: string): boolean {
  if (!given || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// Segredo esperado, lido do banco e guardado por 5 minutos (null = nenhum segredo gravado).
const SECRET_TTL_MS = 5 * 60_000;
let secretCache: { value: string | null; at: number } | null = null;
async function expectedSecret(supabase: any, refresh = false): Promise<string | null> {
  if (!refresh && secretCache && Date.now() - secretCache.at < SECRET_TTL_MS) return secretCache.value;
  const { data, error } = await supabase.rpc("push_webhook_secret");
  if (error) throw error;
  secretCache = { value: typeof data === "string" && data ? data : null, at: Date.now() };
  return secretCache.value;
}

// A chamada veio do banco? Sem segredo gravado, aceita (como antes). Se o valor não confere, relê
// uma vez: o segredo pode ter sido trocado depois da última leitura.
async function fromDatabase(supabase: any, given: string | null): Promise<boolean> {
  try {
    let expected = await expectedSecret(supabase);
    if (expected && !sameSecret(given, expected)) expected = await expectedSecret(supabase, true);
    return !expected || sameSecret(given, expected);
  } catch (error: any) {
    // Não conseguiu ler o segredo: segue com a proteção de sempre (claim_push) em vez de parar os avisos.
    console.error("push_webhook_secret failed", error?.message);
    return true;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let notificationId: string | undefined;
  try {
    notificationId = (await req.json())?.notification_id;
  } catch {
    // corpo inválido
  }
  if (!notificationId || !/^[0-9a-f-]{36}$/i.test(notificationId)) return new Response("Bad request", { status: 400 });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  if (!(await fromDatabase(supabase, req.headers.get("x-push-secret")))) return new Response("Forbidden", { status: 403 });

  // Só envia uma vez, e só para avisos recentes e não lidos (quem chamar com um id qualquer não consegue nada).
  const { data: claimed, error: claimError } = await supabase.rpc("claim_push", { p_notification: notificationId });
  if (claimError) {
    console.error("claim_push failed", claimError.message);
    return new Response("Error", { status: 500 });
  }
  const notification = (claimed as any[] | null)?.[0];
  if (!notification) return new Response(JSON.stringify({ sent: 0 }), { headers: { "Content-Type": "application/json" } });

  const { data: subs, error: subsError } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", notification.user_id);
  // Falha antes de tentar enviar: devolve o aviso para a fila (senão ficaria "enviado" sem ter ido).
  const release = () => supabase.from("notifications").update({ pushed_at: null }).eq("id", notification.id);
  if (subsError) {
    console.error("load subscriptions failed", subsError.message);
    await release();
    return new Response("Error", { status: 500 });
  }

  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT") ?? "mailto:contato@nutrichef.app",
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!,
  );

  const msg = message(notification.kind, notification.data ?? {}, notification.user_id);
  const payload = JSON.stringify({ ...msg, tag: `${notification.kind}:${notification.ref_id ?? notification.id}` });

  let sent = 0;
  let transientFailures = 0;
  await Promise.all(
    (subs ?? []).map(async (s: any) => {
      // Mesma lista de serviços aceita no banco: endereço fora dela nunca recebe requisição.
      if (!PUSH_ENDPOINT.test(String(s.endpoint))) {
        await supabase.from("push_subscriptions").delete().eq("id", s.id);
        return;
      }
      // Falha passageira (rede, 429, 5xx): tenta de novo algumas vezes, com espera crescente.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24 });
          sent++;
          return;
        } catch (error: any) {
          const status = Number(error?.statusCode) || 0;
          if (status === 404 || status === 410) {
            await supabase.from("push_subscriptions").delete().eq("id", s.id);
            return;
          }
          const transient = status === 0 || status === 429 || status >= 500;
          if (!transient || attempt === 2) {
            console.error("push failed", status, error?.body ?? error?.message);
            if (transient) transientFailures++;
            return;
          }
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        }
      }
    }),
  );
  // Nenhum aparelho recebeu por falha passageira: volta para a fila, para o próximo envio.
  if (sent === 0 && transientFailures > 0) await release();

  return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
});
