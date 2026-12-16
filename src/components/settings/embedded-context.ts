import { createContext } from 'react';

/**
 * Set inside a SettingsStack. `embedded` means the panel is one card of
 * a page with several; its groups render flat inside it instead of as
 * cards of their own.
 */
export const EmbeddedContext = createContext({ embedded: false, paired: false });
