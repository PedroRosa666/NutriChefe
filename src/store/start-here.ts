// Recursos que o cartão "Comece por aqui" está mostrando agora (pendentes e visíveis). As dicas no
// momento certo consultam aqui para não repetir o mesmo recurso na mesma tela.
import { create } from 'zustand';
import type { FeatureId } from '../lib/feature-usage';

interface StartHereState {
  showing: Set<FeatureId>;
  setShowing: (ids: FeatureId[]) => void;
}

export const useStartHereStore = create<StartHereState>()((set) => ({
  showing: new Set(),
  setShowing: (ids) => set({ showing: new Set(ids) }),
}));
