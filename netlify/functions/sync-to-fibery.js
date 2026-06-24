const { getStore } = require('@netlify/blobs');

const FIBERY_DOMAIN = 'sam.fibery.io';
const FIBERY_TYPE = 'external sync/Idea collector cleaner'; // corrected casing per Fibery error message

exports.handler = async (event) => {
  const store = getStore('sync-logs');
  const startedAt = new Date().toISOString();

  // Helper to record what happened, so the UI can show it
  async function logRun(result) {
    const entry = {
      timestamp: startedAt,
      ...result,
    };
    try {
      await store.setJSON('last-run', entry);
      // Keep a short history too (last 20 runs)
      let history = [];
      try {
        history = (await store.get('history', { type: 'json' })) || [];
      } catch (e) {
        history = [];
      }
      history.unshift(entry);
      history = history.slice(0, 20);
      await store.setJSON('history', history);
    } catch (e) {
      console.error('Failed to write log to Netlify Blobs:', e);
    }
  }

  // 1. Auth check
  if (event.headers['x-webhook-secret'] !== process.env.WEBHOOK_SECRET) {
    await logRun({ status: 'error', stage: 'auth', message: 'Invalid or missing webhook secret' });
    return { statusCode: 401, body: 'Unauthorized' };
  }

  // 2. Parse payload
  let payload;
  try {
    payload = JSON.parse(event.body);
  } catch (e) {
    await logRun({ status: 'error', stage: 'parse', message: 'Invalid JSON body', rawBody: event.body });
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  const record = payload.record;
  if (!record) {
    await logRun({ status: 'error', stage: 'parse', message: 'No "record" field in payload', payload });
    return { statusCode: 400, body: 'No record in payload' };
  }

  const FIBERY_TOKEN = process.env.FIBERY_API_TOKEN;
  if (!FIBERY_TOKEN) {
    await logRun({ status: 'error', stage: 'config', message: 'FIBERY_API_TOKEN is not set' });
    return { statusCode: 500, body: 'Server misconfigured' };
  }

  const headers = {
    'Authorization': `Token ${FIBERY_TOKEN}`,
    'Content-Type': 'application/json',
  };

  try {
    // 3. Dedupe guard — check if this Row ID already exists in Fibery
    const queryRes = await fetch(`https://${FIBERY_DOMAIN}/api/commands`, {
      method: 'POST',
      headers,
      body: JSON.stringify([
        {
          command: 'fibery.entity/query',
          args: {
            query: {
              'q/from': FIBERY_TYPE,
              'q/select': ['fibery/id'],
              'q/where': ['=', ['Row ID'], '$rowId'],
              'q/limit': 1,
            },
            params: { '$rowId': record['Row ID'] },
          },
        },
      ]),
    });

    const queryRaw = await queryRes.text();
    let queryData;
    try {
      queryData = JSON.parse(queryRaw);
    } catch (e) {
      await logRun({
        status: 'error',
        stage: 'fibery-query-parse',
        message: 'Could not parse Fibery query response',
        fiberyResponse: queryRaw,
      });
      return { statusCode: 502, body: 'Bad Fibery response' };
    }

    const queryCommandOk = queryRes.ok && Array.isArray(queryData) && queryData[0]?.success === true;

    if (!queryCommandOk) {
      await logRun({
        status: 'error',
        stage: 'fibery-query',
        message: queryData?.[0]?.result?.message || `Fibery query failed (HTTP ${queryRes.status})`,
        fiberyResponse: queryRaw,
        record,
      });
      return { statusCode: 502, body: 'Fibery query error' };
    }

    const existing = queryData?.[0]?.result;

    if (existing && existing.length > 0) {
      await logRun({
        status: 'skipped',
        stage: 'dedupe',
        message: `Row ID ${record['Row ID']} already exists in Fibery, skipped.`,
        record,
      });
      return { statusCode: 200, body: 'Skipped (duplicate)' };
    }

    // 4. Create the entity
    const entity = {
      'Title': record['Title'],
      'Idea': record['Idea'],
      'Category': record['Category'],
      'Tags': record['Tags'],
      'Other Tags': record['Other Tags'],
      'Row ID': record['Row ID'],
    };

    const createRes = await fetch(`https://${FIBERY_DOMAIN}/api/commands`, {
      method: 'POST',
      headers,
      body: JSON.stringify([
        {
          command: 'fibery.entity/create',
          args: { type: FIBERY_TYPE, entity },
        },
      ]),
    });

    const createRaw = await createRes.text();
    let createData;
    try {
      createData = JSON.parse(createRaw);
    } catch (e) {
      createData = null;
    }
    const createCommandOk = createRes.ok && Array.isArray(createData) && createData[0]?.success === true;

    if (!createCommandOk) {
      await logRun({
        status: 'error',
        stage: 'fibery-create',
        message: createData?.[0]?.result?.message || `Fibery create failed (HTTP ${createRes.status})`,
        fiberyResponse: createRaw,
        entitySent: entity,
      });
      return { statusCode: 502, body: 'Fibery API error' };
    }

    await logRun({
      status: 'success',
      stage: 'create',
      message: `Created entity for Row ID ${record['Row ID']}`,
      entitySent: entity,
      fiberyResponse: createRaw,
    });

    return { statusCode: 200, body: 'OK' };
  } catch (err) {
    await logRun({ status: 'error', stage: 'exception', message: err.message, stack: err.stack });
    return { statusCode: 500, body: 'Error syncing to Fibery' };
  }
};
