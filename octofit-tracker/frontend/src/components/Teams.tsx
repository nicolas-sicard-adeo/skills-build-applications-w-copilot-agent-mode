import { useEffect, useState } from 'react';
import { getJson } from '../api/client.js';
import { CapabilityCard } from './CapabilityCard.js';

type Team = { name: string; mascot?: string; members: string[] };

export default function Teams() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getJson<{ teams: Team[] }>('/api/teams')
      .then((data) => setTeams(data.teams))
      .catch((requestError: Error) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <CapabilityCard
      title="Teams"
      description="Manage teams and members."
      loading={loading}
      error={error}
      emptyText="No teams found."
      isEmpty={teams.length === 0}
    >
      <ul className="list-group">
        {teams.map((team) => (
          <li className="list-group-item" key={team.name}>
            {team.name}{team.mascot ? ` - ${team.mascot}` : ''}
            {team.members.length > 0 && `: ${team.members.join(', ')}`}
          </li>
        ))}
      </ul>
    </CapabilityCard>
  );
}
