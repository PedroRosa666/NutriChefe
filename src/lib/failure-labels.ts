// Nomes legíveis do bloco "Onde travam" (/admin). Desconhecido volta como está (o técnico ainda diz algo).
import type { Translations } from './i18n/translations';

type FailureTexts = Translations['adminPanel']['failures'];

export const labelScreen = (screen: string, f: FailureTexts): string => f.screens[screen] ?? screen;

export function labelKind(kind: string, f: FailureTexts): string {
  if (f.kinds[kind]) return f.kinds[kind];
  const http = /^http_(\d{3})$/.exec(kind);
  if (http) return (Number(http[1]) >= 500 ? f.serverError : f.refused).replace('{status}', http[1]);
  return kind;
}
