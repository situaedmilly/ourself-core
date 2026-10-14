
async function test() {
  const token = '***';
  const headers = { 'x-ourself-token': token, 'Content-Type': 'application/json' };
  const url = 'http://localhost:3001/local/telegram/propose';
  const sender_id = '7083863836';
  const action = 'pwd';
  const update_id = 'debug_update_' + Date.now();

  try {
    console.log('Sending request 1...');
    await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sender_id, action, update_id }) });
    console.log('Sending request 2...');
    await fetch(url, { method: 'POST', headers, body: JSON.stringify({ sender_id, action, update_id }) });
  } catch (e) {
    console.error('Test failed:', e);
  }
}
test();
