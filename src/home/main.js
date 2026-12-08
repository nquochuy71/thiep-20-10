import {
  ArrowRight, ArrowUpRight, Cake, CalendarClock, Clock, createIcons, Dices, LockKeyhole, LogIn, LogOut, Mail,
} from 'lucide';
import { removeLegacySession, signOut, watchPublicSession } from '../auth/client.js';
import { armFeatureFullscreen } from '../fullscreen/feature.js';
import './fullscreen.js';

const signIn = document.querySelector('#hubSignIn');
const signOutButton = document.querySelector('#hubSignOut');
const guestAccess = document.querySelector('#guestAccess');
const memberTools = document.querySelectorAll('[data-member-tool]');
const accountStatus = document.querySelector('#hubAccountStatus');
armFeatureFullscreen(document.querySelector('#menuGrid'));

createIcons({ icons: { ArrowRight, ArrowUpRight, Cake, CalendarClock, Clock, Dices, LockKeyhole, LogIn, LogOut, Mail } });
removeLegacySession();

watchPublicSession((signedIn) => {
  signIn.hidden = signedIn;
  signOutButton.hidden = !signedIn;
  guestAccess.hidden = signedIn;
  memberTools.forEach((tool) => { tool.hidden = !signedIn; });
  accountStatus.hidden = true;
});

signOutButton.addEventListener('click', async () => {
  signOutButton.disabled = true;
  accountStatus.hidden = true;
  try {
    await signOut();
  } catch {
    signOutButton.disabled = false;
    accountStatus.textContent = 'Chưa đăng xuất được. Vui lòng thử lại.';
    accountStatus.hidden = false;
  }
});
