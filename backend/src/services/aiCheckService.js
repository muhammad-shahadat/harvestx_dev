// FR-11. The result is an automated hint for the reviewer, never proof of anything (FR-11e).
const RESULTS = ['match', 'mismatch', 'uncertain'];
const DEFAULT_TIMEOUT_MS = 10_000;

// No service is chosen yet (API_PLAN decision 4), so every image goes to a person.
const stubChecker = async () => ({ result: 'uncertain', raw: { stub: true } });

let checker = stubChecker;
let timeoutMs = DEFAULT_TIMEOUT_MS;

// Tests replace the checker; calling this with nothing restores the stub.
export const setImageChecker = (replacement = stubChecker, { timeout } = {}) => {
  checker = replacement;
  timeoutMs = timeout ?? DEFAULT_TIMEOUT_MS;
};

// Never throws: an unavailable check is the result "failed" and blocks nothing (FR-11f). Call it
// outside any transaction.
export const checkImage = async ({ url, cropName }) => {
  let timer;
  try {
    const answer = await Promise.race([
      checker({ url, cropName }),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('The AI check timed out')), timeoutMs);
      }),
    ]);
    if (!RESULTS.includes(answer?.result)) {
      throw new Error('The AI check gave no usable result');
    }
    return { result: answer.result, raw: answer.raw ?? null };
  } catch (error) {
    console.error('AI image check failed:', error.message);
    return { result: 'failed', raw: null };
  } finally {
    clearTimeout(timer);
  }
};
