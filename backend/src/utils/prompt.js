import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

const question = (label, { input, output }) =>
  new Promise((resolve, reject) => {
    const readline = createInterface({ input, output, terminal: true, historySize: 0 });
    let answered = false;
    // Ctrl+C or Ctrl+D ends the interface without an answer.
    readline.on('SIGINT', () => readline.close());
    readline.on('close', () => {
      if (!answered) {
        reject(new Error('Cancelled'));
      }
    });
    readline.question(label, (answer) => {
      answered = true;
      readline.close();
      resolve(answer);
    });
  });

export const ask = (label, { input = process.stdin, output = process.stdout } = {}) =>
  question(label, { input, output });

// readline echoes through its output stream, so it gets one that discards everything and the
// label is written separately.
export const askHidden = async (label, { input = process.stdin, output = process.stdout } = {}) => {
  const discard = new Writable({
    write(chunk, encoding, done) {
      done();
    },
  });
  output.write(label);
  try {
    return await question('', { input, output: discard });
  } finally {
    output.write('\n');
  }
};
