interface Paddle {
  Environment: { set(name: 'sandbox'): void };
  Initialize(o: { token: string; eventCallback(e: { name?: string }): void }): void;
  Checkout: { open(o: { transactionId: string }): void };
}
declare global {
  interface Window {
    Paddle?: Paddle;
  }
}
let ready: Promise<Paddle> | null = null;
let finished: ((paid: boolean) => void) | null = null;

/** Paddle's checkout can only be used from their own address. */
function loadPaddle(token: string, sandbox: boolean) {
  ready ??= new Promise<Paddle>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
    script.onload = () => {
      const paddle = window.Paddle!;
      if (sandbox) paddle.Environment.set('sandbox');
      let paid = false;
      paddle.Initialize({
        token,
        eventCallback(e) {
          if (e.name === 'checkout.loaded') paid = false;
          if (e.name === 'checkout.completed') paid = true;
          if (e.name === 'checkout.closed') finished?.(paid);
        },
      });
      resolve(paddle);
    };
    script.onerror = () => {
      ready = null;
      script.remove();
      reject(new Error('The checkout could not be loaded. Check your connection, or whether a blocker stops cdn.paddle.com.'));
    };
    document.head.append(script);
  });
  return ready;
}

/** Shows the checkout. Resolves when it is closed: true after paying. */
export async function payWithPaddle(o: { token: string; sandbox: boolean; transaction: string }) {
  const paddle = await loadPaddle(o.token, o.sandbox);
  return new Promise<boolean>((resolve) => {
    finished = resolve;
    paddle.Checkout.open({ transactionId: o.transaction });
  });
}
