
async function test() {
  const token = '***';
  const headers = { 'x-ourself-token': token, 'Content-Type': 'application/json' };
  const url = 'http://localhost:3001/local/telegram/propose';
  const sender_id = '7083863836';
  const action = 'pwd';
  const update_id = 'idempotency_test_final_v5_' + Date.now();

  try {
    console.log('Sending request 1...');
    const res1 = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sender_id, action, update_id }) });
    const data1 = await res1.json();
    console.log('Request 1 Result:', res1.status, data1.id);

    console.log('Sending request 2...');
    const res2 = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sender_id, action, update_id }) });
    const data2 = await res2.json();
    console.log('Request 2 Result:', res2.status, data2.id);

    if (data1.id === data2.id) {
      console.log('SUCCESS: Idempotency verified.');
    } else {
      console.log('FAILURE: Different IDs created.');
    }
  } catch (e) {
    console.error('Test failed:', e);
  }
}
test();
