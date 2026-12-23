import { ref } from 'vue';

/** For a button that asks the server something: whether it is busy, and what went wrong. */
export function useAction() {
  const busy = ref(false);
  const error = ref('');
  /** Returns whether it worked. */
  async function run(job: () => Promise<unknown>) {
    if (busy.value) return false;
    busy.value = true;
    error.value = '';
    try {
      await job();
      return true;
    } catch (err) {
      error.value = (err as Error).message;
      return false;
    } finally {
      busy.value = false;
    }
  }
  return { busy, error, run };
}
