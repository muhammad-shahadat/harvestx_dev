import { env } from '../config/env.js';

// No user-supplied text goes into these mails: registration can target any address,
// so a name field would let a stranger write part of a message sent in our name.
const link = (path, token) => `${env.appUrl}${path}${token ? `?token=${token}` : ''}`;

const TEMPLATES = {
  verify_email: {
    en: ({ token }) => ({
      subject: 'Verify your HarvestX email',
      text: `Open this link to verify your email address. It works once, for 24 hours.\n\n${link('/verify-email', token)}\n\nIf you did not create a HarvestX account, ignore this email.`,
    }),
    bn: ({ token }) => ({
      subject: 'আপনার HarvestX ইমেইল যাচাই করুন',
      text: `ইমেইল ঠিকানা যাচাই করতে এই লিংকটি খুলুন। লিংকটি ২৪ ঘণ্টার মধ্যে একবার ব্যবহার করা যাবে।\n\n${link('/verify-email', token)}\n\nআপনি HarvestX অ্যাকাউন্ট না খুলে থাকলে এই ইমেইলটি উপেক্ষা করুন।`,
    }),
  },
  already_registered: {
    en: () => ({
      subject: 'You already have a HarvestX account',
      text: `Someone tried to register with this email address, which already has an account. Nothing was changed.\n\nSign in: ${link('/login')}\nForgot your password: ${link('/forgot-password')}\n\nIf this was not you, ignore this email.`,
    }),
    bn: () => ({
      subject: 'আপনার আগে থেকেই একটি HarvestX অ্যাকাউন্ট আছে',
      text: `এই ইমেইল ঠিকানা দিয়ে কেউ নিবন্ধন করতে চেয়েছে, কিন্তু এই ঠিকানায় আগে থেকেই অ্যাকাউন্ট আছে। কিছুই পরিবর্তন করা হয়নি।\n\nলগইন: ${link('/login')}\nপাসওয়ার্ড ভুলে গেলে: ${link('/forgot-password')}\n\nআপনি না করে থাকলে এই ইমেইলটি উপেক্ষা করুন।`,
    }),
  },
  password_reset: {
    en: ({ token }) => ({
      subject: 'Reset your HarvestX password',
      text: `Open this link to set a new password. It works once, for 1 hour.\n\n${link('/reset-password', token)}\n\nIf you did not ask for this, ignore this email.`,
    }),
    bn: ({ token }) => ({
      subject: 'আপনার HarvestX পাসওয়ার্ড রিসেট করুন',
      text: `নতুন পাসওয়ার্ড দিতে এই লিংকটি খুলুন। লিংকটি ১ ঘণ্টার মধ্যে একবার ব্যবহার করা যাবে।\n\n${link('/reset-password', token)}\n\nআপনি অনুরোধ না করে থাকলে এই ইমেইলটি উপেক্ষা করুন।`,
    }),
  },
  staff_invite: {
    en: ({ token }) => ({
      subject: 'Set your HarvestX staff password',
      text: `A HarvestX staff account was created for this email address. Open this link to set your password. It works once, for 72 hours.\n\n${link('/reset-password', token)}\n\nAfter that, use "Forgot your password": ${link('/forgot-password')}`,
    }),
    bn: ({ token }) => ({
      subject: 'আপনার HarvestX স্টাফ পাসওয়ার্ড সেট করুন',
      text: `এই ইমেইল ঠিকানার জন্য একটি HarvestX স্টাফ অ্যাকাউন্ট খোলা হয়েছে। পাসওয়ার্ড সেট করতে এই লিংকটি খুলুন। লিংকটি ৭২ ঘণ্টার মধ্যে একবার ব্যবহার করা যাবে।\n\n${link('/reset-password', token)}\n\nসময় পার হলে "পাসওয়ার্ড ভুলে গেছি" ব্যবহার করুন: ${link('/forgot-password')}`,
    }),
  },
  use_google: {
    en: () => ({
      subject: 'Sign in to HarvestX with Google',
      text: `Your HarvestX account uses Google Sign-In and has no password. Use "Sign in with Google": ${link('/login')}\n\nIf you did not ask for this, ignore this email.`,
    }),
    bn: () => ({
      subject: 'Google দিয়ে HarvestX-এ লগইন করুন',
      text: `আপনার HarvestX অ্যাকাউন্টে Google সাইন-ইন ব্যবহার করা হয়, কোনো পাসওয়ার্ড নেই। "Google দিয়ে সাইন ইন" ব্যবহার করুন: ${link('/login')}\n\nআপনি অনুরোধ না করে থাকলে এই ইমেইলটি উপেক্ষা করুন।`,
    }),
  },
};

export const buildEmail = (kind, language, data) =>
  (TEMPLATES[kind][language] ?? TEMPLATES[kind].bn)(data);
