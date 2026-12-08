export function smsConfiguration() {
  const account = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!account || !/^AC[a-f0-9]{32}$/i.test(account) || !token || !from) return null;
  return { account, token, from };
}

export async function sendVerificationCode(
  config: NonNullable<ReturnType<typeof smsConfiguration>>,
  phone: string,
  code: string,
  transport: typeof fetch = fetch,
) {
  const authorization = Buffer.from(config.account + ':' + config.token).toString('base64');
  const response = await transport(
    'https://api.twilio.com/2010-04-01/Accounts/' + config.account + '/Messages.json',
    {
      method: 'POST',
      headers: { Authorization: 'Basic ' + authorization },
      body: new URLSearchParams({ From: config.from, To: phone, Body: 'Your eTaxOptimize SA verification code is ' + code + '. It expires in five minutes.' }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) throw new Error('SMS provider rejected the verification message.');
}

