import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  Activity,
  BookOpen,
  CalendarRange,
  Library,
  MessageSquareText,
  Network,
  Settings,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

export const MODULE_KEYS = [
  'curriculum',
  'planner',
  'notebook',
  'knowledge',
  'leisure',
  'assistant',
  'activity',
  'settings',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export interface ModuleDef {
  key: ModuleKey;
  /** Formal module name (product.md §2). */
  label: string;
  icon: LucideIcon;
  Page: LazyExoticComponent<ComponentType>;
}

/** Each module is its own chunk (route-level code splitting, design §10). */
export const MODULES: readonly ModuleDef[] = [
  { key: 'curriculum', label: 'Curriculum & Assessment', icon: BookOpen, Page: lazy(() => import('@features/curriculum/CurriculumPage')) },
  { key: 'planner', label: 'Academic Planner & Load Balancer', icon: CalendarRange, Page: lazy(() => import('@features/planner/PlannerPage')) },
  { key: 'notebook', label: 'Source Notebook & Recall Lab', icon: Library, Page: lazy(() => import('@features/notebook/NotebookPage')) },
  { key: 'knowledge', label: 'Knowledge Repository & Concept Graph', icon: Network, Page: lazy(() => import('@features/knowledge/KnowledgePage')) },
  { key: 'leisure', label: 'Leisure & Recovery', icon: Trophy, Page: lazy(() => import('@features/leisure/LeisurePage')) },
  { key: 'assistant', label: 'Study Assistant', icon: MessageSquareText, Page: lazy(() => import('@features/assistant/AssistantPage')) },
  { key: 'activity', label: 'Activity Log', icon: Activity, Page: lazy(() => import('@features/activity/ActivityPage')) },
  { key: 'settings', label: 'Settings', icon: Settings, Page: lazy(() => import('@features/settings/SettingsPage')) },
];
