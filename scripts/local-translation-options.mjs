import path from 'node:path';

export function localTranslationOptions(args, root, projectEnvAvailable = false) {
  const online = args.includes('--online');
  const option = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
  const cap = Number(option('--budget') ?? '1');
  const id = option('--budget-id') ?? 'lectura-live-preview';
  if (online && (!Number.isFinite(cap) || cap <= 0 || cap > 1 || !/^[\w:-]{1,120}$/u.test(id))) throw new Error('Online preview requires a budget greater than $0 and no greater than $1, and a valid persistent budget ID.');
  return { online, budgetId: online ? id : null, budgetUsd: online ? cap : null,
    serviceArgs: ['--var', `LECTURA_ALLOW_MODEL_REQUESTS:${online ? 'true' : 'false'}`,
      ...(online ? ['--var', `LECTURA_REQUEST_BUDGET_ID:${id}`, '--var', `LECTURA_REQUEST_BUDGET_USD:${cap}`] : []),
      // Read the authorized existing env file as Wrangler secrets. The key is
      // never copied into argv, runtime.json, browser vars or another env file.
      ...(online && projectEnvAvailable ? ['--env-file', path.join(root, '.env.local')] : []),
    ],
  };
}
