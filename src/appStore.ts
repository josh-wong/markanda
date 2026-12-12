import { create } from 'zustand';
import type { TabName } from './tabs';

interface AppState {
  activeTab: TabName;
  selectTab: (tab: TabName) => void;
}

export const useAppStore = create<AppState>((set) => ({
  activeTab: 'Overview',
  selectTab: (tab) => set({ activeTab: tab }),
}));
