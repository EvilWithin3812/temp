// Public interface of the accounts module. Other modules import from here only.
export type { AccountsService, MicrosoftProfile, SignInGate } from './service';
export type { Account, AccountRef, PublicProfile, NewAccount } from './types';
export type { AccountsRepository } from './repository';
export type { PeopleRepository } from './peopleRepository';
export type { PeopleReport } from './peopleReport';
export type { AccountStatus } from './accountMachine';
export { EnrollmentTaken } from './types';
export { createAccountsService } from './service';
export { meRouter } from './routes';
export { createMemoryAccountsRepository } from './memoryRepository';
export { createPgAccountsRepository } from './pgRepository';
export { createPgPeopleRepository } from './pgPeopleRepository';
export { ADMIN_PEOPLE_PAGE_SIZE, createPeopleReport } from './peopleReport';
export { DEV_ACCOUNTS, devMicrosoftProfile, type DevAccount } from './devAccounts';
export { namedAuthor } from './publicAuthor';
