import { parse } from 'dotenv';
/**
 * Many local phones at once, for the Twilio inbound webhook.
 *
 * The sibling of `sms-client.ts`: where that script is one interactive
 * phone, this one drives N phones through the same scripted conversation
 * concurrently, so the pipeline's per-sender queues are exercised against
 * each other. Payloads are Twilio-shaped and signed with TWILIO_AUTH_TOKEN,
 * so the webhook's signature path stays exercised. With
 * TWILIO_FAKE_SMS_OUTBOX set in the server env, replies are counted per
 * phone from the outbox file and the summary says whether every phone got
 * one reply per pipeline message. Counts catch lost or duplicated replies,
 * not replies delivered to the wrong phone: to rule out crossed replies,
 * check what each phone's run produced (for a voting script, each
 * sender's saved ballot).
 *
 * Usage:
 *   pnpm sms:swarm --senders 8 --from-start +16147300001 \
 *     --to +13306254729 --script 'SHOW|101 102|LIST|SUBMIT'
 *
 * The script is pipe-separated; each part is one inbound text, sent in
 * order with --gap milliseconds between (room for the Inngest run), while
 * all senders run at once, staggered by --stagger milliseconds.
 *
 * Needs what sms-client.ts needs: the api server, the Inngest dev server,
 * a shared TWILIO_AUTH_TOKEN, TWILIO_FAKE_SMS_OUTBOX for reply counting —
 * and each sender's number must already belong to a confirmed, enrolled
 * voter (the signup flow needs real Twilio Verify, so seed voters instead).
 */
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';

const DEFAULT_URL = 'http://localhost:3101/api/v1/notifications/twilio/inbound';
const DEFAULT_SCRIPT = 'SHOW|LIST';
const POLL_MS = 300;

interface OutboxLine {
  to: string;
  body: string;
}

// The same parser the server uses, so one .env.local reads identically
// in both places (comments, quoting, line endings).
const readEnvLocal = (): Record<string, string> =>
  existsSync('.env.local') ? parse(readFileSync('.env.local')) : {};

const envLocal = readEnvLocal();
const env = (key: string): string | undefined =>
  process.env[key] ?? envLocal[key];

const parseArgs = () => {
  const args = process.argv.slice(2);
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const known = [
      '--senders',
      '--from-start',
      '--to',
      '--url',
      '--gap',
      '--stagger',
      '--script',
    ];
    if (known.includes(arg)) {
      const value = args[++i];
      if (!value) {
        console.error(`${arg} needs a value`);
        process.exit(1);
      }
      flags[arg.slice(2)] = value;
    } else {
      console.error(`Unknown argument ${arg}`);
      process.exit(1);
    }
  }
  return flags;
};

const signTwilioRequest = (
  authToken: string,
  url: string,
  params: Record<string, string>,
): string => {
  const data =
    url +
    Object.keys(params)
      .sort()
      .map((key) => key + params[key])
      .join('');
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
};

/** `+16147300001` + 2 -> `+16147300003`; the leading `+` survives. */
const phoneAt = (fromStart: string, offset: number): string =>
  `+${(BigInt(fromStart.replace('+', '')) + BigInt(offset)).toString()}`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Counts outbox replies per recipient; the conversation itself is not
// printed, because eight interleaved conversations do not read as one.
const watchOutbox = (path: string, replies: Map<string, number>) => {
  // Start at the file's current end, before anything is sent; a file that
  // does not exist yet is empty, so the reply that creates it is not lost.
  let offset = existsSync(path) ? statSync(path).size : 0;
  let carry = '';

  const poll = async () => {
    try {
      const { size } = await stat(path);
      if (size < offset) {
        // Truncated or replaced; read it from the start.
        offset = 0;
        carry = '';
      }
      if (size <= offset) {
        return;
      }
      const handle = await open(path, 'r');
      try {
        const { buffer, bytesRead } = await handle.read({
          buffer: Buffer.alloc(size - offset),
          position: offset,
        });
        offset += bytesRead;
        carry += buffer.toString('utf8', 0, bytesRead);
      } finally {
        await handle.close();
      }
      const lines = carry.split('\n');
      carry = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) {
          continue;
        }
        try {
          const message: OutboxLine = JSON.parse(line);
          if (replies.has(message.to)) {
            replies.set(message.to, (replies.get(message.to) ?? 0) + 1);
          }
        } catch {
          continue;
        }
      }
    } catch {
      // Not created yet; keep waiting.
    }
  };

  const timer = setInterval(() => {
    void poll();
  }, POLL_MS);
  return () => clearInterval(timer);
};

const main = async () => {
  const flags = parseArgs();
  const authToken = env('TWILIO_AUTH_TOKEN');
  if (!authToken) {
    console.error(
      'TWILIO_AUTH_TOKEN is not set (env or .env.local). Set it to the same string the api server uses; any value works, no Twilio account needed.',
    );
    process.exit(1);
  }
  const url = flags.url ?? DEFAULT_URL;
  const senders = Number(flags.senders ?? 4);
  const fromStart = flags['from-start'] ?? '+16145550101';
  const to = flags.to;
  const gap = Number(flags.gap ?? 3000);
  const stagger = Number(flags.stagger ?? 150);
  const script = (flags.script ?? DEFAULT_SCRIPT).split('|');
  const outbox = env('TWILIO_FAKE_SMS_OUTBOX');

  const phones = Array.from({ length: senders }, (_, k) =>
    phoneAt(fromStart, k),
  );
  const replies = new Map(phones.map((phone) => [phone, 0]));
  const stopWatching = outbox ? watchOutbox(outbox, replies) : null;
  if (!outbox) {
    console.error(
      'TWILIO_FAKE_SMS_OUTBOX is not set, so replies cannot be counted; only webhook statuses will be reported.',
    );
  }

  const failures: Array<{ from: string; body: string; status: number }> = [];
  let sent = 0;

  const converse = async (from: string) => {
    for (const body of script) {
      const params: Record<string, string> = {
        MessageSid: `SM${randomBytes(16).toString('hex')}`,
        From: from,
        Body: body,
        ...(to ? { To: to } : {}),
      };
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Twilio-Signature': signTwilioRequest(authToken, url, params),
        },
        body: new URLSearchParams(params).toString(),
      });
      sent += 1;
      if (response.status !== 200) {
        failures.push({ from, body, status: response.status });
      }
      await response.text();
      await sleep(gap);
    }
  };

  console.log(
    `swarm: ${senders} phones from ${phones[0]} to ${phones[phones.length - 1]}, ${script.length} texts each -> ${url}`,
  );
  const startedAt = Date.now();
  await Promise.all(
    phones.map((from, k) => sleep(k * stagger).then(() => converse(from))),
  );
  // The last pipeline runs are still replying after the last webhook ack.
  if (stopWatching) {
    await sleep(8000);
    stopWatching();
  }

  console.log(
    JSON.stringify(
      {
        senders,
        sent,
        failures: failures.length,
        wallSeconds: Math.round((Date.now() - startedAt) / 1000),
        ...(outbox
          ? {
              repliesPerPhone: Object.fromEntries(replies),
              repliesTotal: [...replies.values()].reduce((a, b) => a + b, 0),
            }
          : {}),
      },
      null,
      1,
    ),
  );
  if (failures.length > 0) {
    console.error('failures:', JSON.stringify(failures.slice(0, 10)));
    process.exit(1);
  }
};

void main();
