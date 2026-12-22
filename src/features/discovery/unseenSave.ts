import { shallowRef } from 'vue'

// The account with a confirmed save it hasn't seen in Saved items yet, shown as a dot beside that
// link. Kept by account, so the dot never shows for another; in memory only.
export const unseenSaveAccount = shallowRef<string>()
