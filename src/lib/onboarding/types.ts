/** Shared shapes for voice setup (client + server). */
export interface KidDraft {
  first_name: string;
  grade: string | null;
  school: string | null; // as the parent said it
  town: string | null;
}

export interface PlatformDraft {
  key: string; // catalog key
  child_names: string[]; // empty = not said
  channels: string[]; // email | sms | push | app
}

export interface InviteDraft {
  name: string | null;
  email: string;
}

/** Research result for one school (from public websites). */
export interface SchoolResearch {
  query: string; // what the parent said
  found: boolean;
  official_name: string | null;
  town: string | null;
  district: string | null;
  website: string | null;
  calendar_url: string | null;
  email_domains: string[];
  platforms: string[]; // catalog keys the school appears to use
  events: { title: string; date: string; end_date: string | null; category: "closure" | "early_dismissal" | "activity" | "general"; evidence: string }[];
  note: string | null;
  error?: string | null;
}
