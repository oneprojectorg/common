import { Roboto, Roboto_Serif, Rubik } from 'next/font/google';
import localFont from 'next/font/local';

// Declares the @font-face rules only; the stack is composed by face name in @op/styles.
// Exported because next/font needs a const binding and noUnusedLocals rejects an unread one.

export const roboto = Roboto({
  subsets: ['latin'],
  // Variable font so font-strong's 450 renders true instead of rounding to 500.
  weight: 'variable',
  display: 'swap',
});

export const robotoItalic = Roboto({
  subsets: ['latin'],
  weight: 'variable',
  style: 'italic',
  // Not preloaded so only a page that sets italic text downloads it.
  preload: false,
  display: 'swap',
});

export const robotoSerif = Roboto_Serif({
  subsets: ['latin'],
  weight: ['300', '400'],
  style: ['normal', 'italic'],
  display: 'swap',
});

export const rubik = Rubik({
  subsets: ['arabic'],
  weight: 'variable',
  // Not preloaded so Latin-only pages never download it; Arabic pages swap in.
  preload: false,
  display: 'swap',
});

// E-13B digits for `PrintMachineNumber`, which sets the paper ballot sheet number; see ./fonts/gnumicr/README.md.
export const gnuMicr = localFont({
  src: './fonts/gnumicr/GnuMICR.ttf',
  variable: '--font-print-machine-number',
  weight: '400',
  style: 'normal',
  // Not preloaded so only a printed ballot sheet downloads it.
  preload: false,
  display: 'block',
});
