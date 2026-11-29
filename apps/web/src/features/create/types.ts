/** Props every create sheet receives from the Create flow host. */
export interface CreateSheetProps {
  /** True while the flow is `submitting`: disable the primary button. */
  submitting: boolean;
  /** Set when the flow is in `error`. */
  error: string | null;
  onClose: () => void;
}
