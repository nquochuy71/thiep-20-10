import { handleSession } from '../server/session.js';

export default {
  fetch(request) {
    return handleSession(request, process.env);
  },
};
