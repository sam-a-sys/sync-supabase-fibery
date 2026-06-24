// Lets you fire a fake Supabase INSERT payload from the UI to test the
// Fibery connection without needing to touch real data.
exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  const SITE_URL = process.env.URL || `https://${event.headers.host}`;
  const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

  const testRecord = {
    Title: `Test idea ${Date.now()}`,
    Idea: 'This is a test row generated from the debug UI.',
    Category: 'Debug',
    Tags: 'test',
    'Other Tags': '',
    'Row ID': `test-${Date.now()}`,
  };

  const fakePayload = {
    type: 'INSERT',
    table: 'idea_collector_buffer',
    schema: 'public',
    record: testRecord,
    old_record: null,
  };

  try {
    const res = await fetch(`${SITE_URL}/.netlify/functions/sync-to-fibery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': WEBHOOK_SECRET,
      },
      body: JSON.stringify(fakePayload),
    });

    const body = await res.text();

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        triggeredWith: testRecord,
        syncFunctionStatus: res.status,
        syncFunctionResponse: body,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
