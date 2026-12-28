import Ably from 'ably';

let restClient: Ably.Rest | null = null;
function getRestClient() {
  const key = process.env.ABLY_API_KEY;
  if (!key) throw new Error('ABLY_API_KEY is not configured.');
  if (!restClient) restClient = new Ably.Rest({ key });
  return restClient;
}

export function eventChannel(eventId: string) {
  return `quizflow:event:${eventId}:live`;
}

export async function publishLiveUpdate(eventId: string, data: { version?: number; action: string }) {
  const client = getRestClient();
  await client.channels.get(eventChannel(eventId)).publish('live:state-changed', {
    eventId,
    action: data.action,
    version: data.version ?? null,
    publishedAt: new Date().toISOString(),
  });
}

export async function createRealtimeTokenRequest(options: { role: 'SUPER_ADMIN' | 'ORGANIZER' | 'PROJECTOR'; eventId: string }) {
  const client = getRestClient();
  const channel = eventChannel(options.eventId);
  const capability = options.role === 'PROJECTOR'
    ? { [channel]: ['subscribe'] }
    : { [channel]: ['subscribe'] };
  return client.auth.createTokenRequest({
    clientId: `${options.role.toLowerCase()}-${options.eventId}`,
    capability: JSON.stringify(capability),
    ttl: 60 * 60 * 1000,
  });
}
