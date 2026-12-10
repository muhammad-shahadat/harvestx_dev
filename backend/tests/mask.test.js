import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { maskText } from '../src/utils/mask.js';

const hidden = (text, expected, kinds) => {
  assert.deepEqual(maskText(text), { text: expected, kinds }, text);
};

describe('FR-14a phone numbers', () => {
  it('hides them in any spelling', () => {
    for (const number of [
      '01712345678',
      '+8801712345678',
      '+880 1712-345678',
      '8801712345678',
      '1712345678',
      '০১৭১২৩৪৫৬৭৮',
      '০১৭ ১২৩ ৪৫৬ ৭৮',
      '+৮৮০ ১৭১২-৩৪৫৬৭৮',
      '৮৮০১৭১২৩৪৫৬৭৮',
      '০১৭১২ 345 678',
      '০১৭-১২৩৪-৫৬৭৮',
      '0 1 7 1 2 3 4 5 6 7 8',
      '017.12.34.56.78',
      '017*12*345*678',
      '０１７１２３４５６７８',
      '02-9876543-21',
      '+44 20 7946 0958',
    ]) {
      hidden(`call ${number} now`, 'call [hidden] now', ['phone']);
    }
  });

  it('keeps quantities, prices and dates', () => {
    for (const text of [
      '1500 kg at 45.50 taka',
      '১২০০ কেজি, দাম ৫৫ টাকা',
      '1,00,000 taka',
      'harvest on 2026-11-29',
      'sacks of 50 kg, 25 kg and 10 kg',
      '0.500 kg packets',
    ]) {
      hidden(text, text, []);
    }
  });
});

describe('FR-14b links and emails', () => {
  it('hides links, keeping the sentence around them', () => {
    hidden('see https://example.com/a?b=1.', 'see [hidden].', ['url']);
    hidden('(www.example.org)', '([hidden])', ['url']);
    hidden('wa.me/8801712345678', '[hidden]', ['url']);
    hidden('shop at my-farm.com.bd today', 'shop at [hidden] today', ['url']);
  });

  it('hides emails and reports every kind once', () => {
    hidden('write to a.b+c@mail.example.com', 'write to [hidden]', ['email']);
    // Neighbouring numbers form one digit run, so they share one mask.
    hidden(
      'x@y.io, z@y.io, example.net, 01712345678, 01812345678',
      '[hidden], [hidden], [hidden], [hidden]',
      ['email', 'url', 'phone'],
    );
  });

  it('stays quick on hostile input', () => {
    const started = Date.now();
    for (const text of ['a'.repeat(2000), '1 '.repeat(1000), 'a.'.repeat(1000), 'www.'.repeat(500)]) {
      maskText(text);
    }

    assert.ok(Date.now() - started < 1000);
  });
});
