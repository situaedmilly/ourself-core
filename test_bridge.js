
async function test() {
  const token = '***';
  const headers = { 'x-ourself-token': token, 'Content-Type': 'application/json' };
  const url = 'http://localhost:3001/local/telegram/propose';
  const sender_id = '7083863836';
  const action = 'pwd';
  const update_id = 'test_update_unique_' + Date.now();

  try {
    console.log('--- TEST 1: Success ---');
    const res1 = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sender_id, action, update_id }) });
    const data1 = await res1.json();
    console.log('Status:', res1.status, 'Body:', JSON.stringify(data1));

    console.log('\n--- TEST 2: Idempotency ---');
    const res2 = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sender_id, action, update_id }) });
    const data2 = await res2.json();
    console.log('Status:', res2.status, 'Body:', JSON.stringify(data2));

    console.log('\n--- TEST 3: Invalid Sender ---');
    const res3 = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sender_id: '123', action, update_id: 'test_update_456' }) });
    const data3 = await res3.json();
    console.log('Status:', res3.status, 'Body:', JSON.stringify(data3));
  } catch (e) {
    console.error('Test failed:', e);
  }
}

test();
