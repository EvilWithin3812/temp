import type { NewAccount } from './types';

const person = (enrollment: string, fullName: string, nameStyle: NewAccount['nameStyle']): NewAccount => ({
  enrollment,
  fullName,
  nameStyle,
  email: `${enrollment.toLowerCase()}@bennett.edu.in`,
});

/** Test students for AUTH_MODE=dev. Same people as the web app's mock. */
export const DEV_ACCOUNTS: readonly NewAccount[] = [
  person('E23BBAU0107', 'Kabir Malhotra', 'first'),
  person('E22CSEU0451', 'Aarav Sharma', 'first_initial'),
  person('E21ECEU0213', 'Meera Iyer', 'first'),
  person('E24BBAU0332', 'Riya Kapoor', 'first_initial'),
  person('E23MECU0118', 'Dev Arora', 'first'),
  person('E25CSEU0907', 'Ishaan Verma', 'first'),
];
