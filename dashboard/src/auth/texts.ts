// Every sentence of the sign-in screens, as S-204 words it. No text may tell a
// stranger which email addresses exist, so one covers every refused sign-in.

import type { Problem } from './cognito';
import type { Ending } from './session';

export const APP_TITLE = 'Tank-AI';

export const SIGN_IN = {
  title: 'Sign in',
  email: 'Email',
  password: 'Password',
  submit: 'Sign in',
  help: 'Forgot your password? Ask your administrator. They can give you a new temporary one.',
  incomplete: 'Type your email and your password.',
};

export const PLEASE_WAIT = 'Please wait…';
export const BACK = 'Back to sign in';
export const SHOW = 'Show';
export const HIDE = 'Hide';

const NO_PLANT_DATA = 'This screen shows no plant data now.';

const NOTICES: Record<Problem | Ending, string> = {
  refused:
    'Sign-in failed. Check email and password. After several wrong attempts, wait up to ' +
    '15 minutes. If you were given a temporary password more than 7 days ago, ask your ' +
    'administrator for a new one.',
  'wrong-code':
    'This code is not right. Wait for the next one and try again. The clock of your phone must ' +
    'be set automatically.',
  'password-not-accepted': 'This password was not accepted. Please choose another one.',
  'too-late': 'That took too long. Please sign in again.',
  'no-connection': 'Could not reach the sign-in service. Check the network.',
  'not-available':
    'This account needs a step that is not available here. Ask your administrator.',
  ended:
    'Your login has ended. Please sign in again. If it does not work, ask your administrator. ' +
    NO_PLANT_DATA,
  'not-accepted':
    'The server did not accept your login. If this happens again, tell your administrator. ' +
    NO_PLANT_DATA,
};

export function noticeText(notice: Problem | Ending): string {
  return NOTICES[notice];
}
