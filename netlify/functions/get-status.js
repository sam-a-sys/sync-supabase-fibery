const { getStore } = require('@netlify/blobs');

exports.handler = async (event) => {
  const store = getStore('sync-logs');

  try {
    const lastRun = (await store.get('last-run', { type: 'json' })) || null;
    const history = (await store.get('history', { type: 'json' })) || [];

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lastRun, history }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
