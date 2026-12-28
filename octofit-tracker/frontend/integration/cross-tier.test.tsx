import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MongoMemoryServer } from '../../backend/node_modules/mongodb-memory-server/index.js';
import { createApp } from '../../backend/src/app.js';
import { connectDatabase, disconnectDatabase } from '../../backend/src/config/database.js';
import { Activity, Team, User } from '../../backend/src/models/index.js';
import { seed } from '../../backend/src/scripts/seed.js';
import App from '../src/App.js';

let mongo: MongoMemoryServer | undefined;
let server: Server | undefined;
let apiOrigin: string;
const previousUri = process.env.MONGODB_URI;
const nativeFetch = globalThis.fetch;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  await seed();
  await connectDatabase();

  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('API did not start on a TCP port');
  apiOrigin = `http://127.0.0.1:${address.port}`;
}, 60_000);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  await disconnectDatabase();
  if (mongo) await mongo.stop();
  if (previousUri === undefined) delete process.env.MONGODB_URI;
  else process.env.MONGODB_URI = previousUri;
}, 60_000);

describe('seeded data, API, and presentation', () => {
  it('renders persisted records and reflects a new activity in the leaderboard', async () => {
    const user = await User.findOne({ email: 'mona@example.com' }).orFail();
    const team = await Team.findOne({ name: 'Octocats' }).orFail();
    expect(user.team?.toString()).toBe(team.id);
    expect(team.members.map(String)).toContain(user.id);

    const createdResponse = await nativeFetch(`${apiOrigin}/api/activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: user.id, teamId: team.id, type: 'run', minutes: 12 }),
    });
    expect(createdResponse.status).toBe(201);
    const { activity } = await createdResponse.json();
    const persisted = await Activity.findById(activity._id).orFail();
    expect(persisted).toMatchObject({ type: 'run', minutes: 12, points: 12 });
    expect(persisted.user.toString()).toBe(user.id);
    expect(persisted.team.toString()).toBe(team.id);

    const leaderboardResponse = await nativeFetch(`${apiOrigin}/api/leaderboard`);
    expect(leaderboardResponse.status).toBe(200);
    const { leaderboard } = await leaderboardResponse.json();
    expect(leaderboard).toEqual([
      { teamName: 'Octocats', totalPoints: 52, rank: 1 },
      { teamName: 'Robocats', totalPoints: 45, rank: 2 },
    ]);

    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (!path.startsWith('/api/')) throw new Error(`Unexpected API URL: ${path}`);
      return nativeFetch(`${apiOrigin}${path}`, init);
    });

    const renderRoute = (route: string) =>
      render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>);

    const activities = renderRoute('/activities');
    expect(await screen.findByText('run - 12 minutes (12 points)')).toBeInTheDocument();
    activities.unmount();

    const teams = renderRoute('/teams');
    expect(await screen.findByText(new RegExp(`Octocats - Mona: ${user.id}`))).toBeInTheDocument();
    teams.unmount();

    const rankings = renderRoute('/leaderboard');
    const list = await screen.findByRole('list');
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Octocats: 52 points',
      'Robocats: 45 points',
    ]);
    rankings.unmount();

    renderRoute('/workouts');
    expect(await screen.findByText('Intervals')).toBeInTheDocument();
    expect(screen.getByText('Recommended for endurance activity goal')).toBeInTheDocument();
  });
});
