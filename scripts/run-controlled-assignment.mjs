// Explicit operator/connector entrypoint; no outbound requests or credentials.
import { runControlledAssignment } from '../src/tasks/controlledAssignment.js';
import { controlledDelivery } from '../src/tasks/controlledDelivery.js';

try {
  const input = JSON.parse(process.argv[2] ?? '{}');
  const result = input.operation === 'run'
    ? await runControlledAssignment(input)
    : controlledDelivery(input);
  console.log(JSON.stringify(result));
} catch {
  console.error('Controlled assignment rejected, or its durable state could not be read or updated.');
  process.exitCode = 1;
}
