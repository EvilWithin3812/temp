export type NameStyle = 'first' | 'first_initial';

/** Identity row. Lives only inside the accounts module; `email` never leaves it. */
export interface AccountRecord {
  id: string;
  enrollment: string;
  email: string;
  fullName: string;
  nameStyle: NameStyle;
  createdAt: Date;
}

export type NewAccount = Omit<AccountRecord, 'id' | 'createdAt'>;

/** What other modules may know about a signed-in student. */
export interface AccountRef {
  accountId: string;
  enrollment: string;
}

/** What other students may see: the chosen display name and the enrollment number. */
export interface PublicProfile {
  name: string;
  enrollment: string;
}
