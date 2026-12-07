import { guardProtectedPage } from './client.js';

// Middleware has guarded the page response. Keep the open tab in sync with the
// cookie's expiration and with logout on another tab.
void guardProtectedPage().catch(() => {});
