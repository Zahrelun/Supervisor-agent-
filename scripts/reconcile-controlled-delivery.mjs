import { controlledDelivery } from '../src/tasks/controlledDelivery.js';
import { reconcileControlledDelivery } from '../src/tasks/reconcileControlledDelivery.js';

try {
  const input = JSON.parse(process.argv[2] ?? '{}');
  const { delivery } = controlledDelivery({...input, operation:'inspect'});
  const result = reconcileControlledDelivery({...input, delivery});
  if (result.state === 'Correlated') {
    controlledDelivery({...input, operation:'receipt', evidence:result.evidence});
  }
  console.log(JSON.stringify(result));
} catch {
  console.error('Read-only provider reconciliation could not be completed.');
  process.exitCode = 1;
}
