// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const config = JSON.parse(await readFile(new URL('profile/config.json', root), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('fetch: no GITHUB_TOKEN set, skipping. The cards will use sample data.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub GraphQL: ${res.status} ${JSON.stringify(body.errors ?? body)}`);
  return body.data;
}

const login = config.username;

const { user } = await gql(
  `query($login: String!) {
    user(login: $login) {
      login avatarUrl(size: 400)
      followers { totalCount }
      pullRequests { totalCount }
      issues { totalCount }
      contributionsCollection {
        contributionYears
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
    }
  }`,
  { login },
);
if (!user) throw new Error(`GitHub user ${login} not found`);

// Commit contributions are reported per year, so add up every year.
let commits = 0;
for (const year of user.contributionsCollection.contributionYears) {
  const d = await gql(
    `query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) { contributionsCollection(from: $from, to: $to) { totalCommitContributions } }
    }`,
    { login, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` },
  );
  commits += d.user.contributionsCollection.totalCommitContributions;
}

// Public, non-fork repos owned by the user: stars and language sizes.
const repos = [];
for (let after = null; ; ) {
  const d = await gql(
    `query($login: String!, $after: String) {
      user(login: $login) {
        repositories(first: 100, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
          pageInfo { hasNextPage endCursor }
          nodes { name stargazerCount languages(first: 20) { edges { size node { name } } } }
        }
      }
    }`,
    { login, after },
  );
  const page = d.user.repositories;
  repos.push(...page.nodes);
  if (!page.pageInfo.hasNextPage) break;
  after = page.pageInfo.endCursor;
}

const sizes = {};
for (const r of repos) for (const e of r.languages.edges) sizes[e.node.name] = (sizes[e.node.name] ?? 0) + e.size;

const levels = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const cal = user.contributionsCollection.contributionCalendar;

const data = {
  fetchedFor: login,
  totals: {
    commits,
    prs: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    repos: repos.length,
    followers: user.followers.totalCount,
  },
  languages: Object.entries(sizes).map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
  calendar: {
    total: cal.totalContributions,
    days: cal.weeks.flatMap((w) => w.contributionDays).map((d) => ({ date: d.date, count: d.contributionCount, level: levels[d.contributionLevel] ?? 0 })),
  },
};

const dataDir = new URL('profile/data/', root);
await mkdir(dataDir, { recursive: true });
await writeFile(new URL('github.json', dataDir), JSON.stringify(data, null, 2) + '\n');

// The avatar is the photo fallback when profile/photo.jpg is missing.
const avatar = await fetch(user.avatarUrl);
if (avatar.ok) await writeFile(new URL('avatar.png', dataDir), Buffer.from(await avatar.arrayBuffer()));

console.log(`fetch: saved ${repos.length} repos, ${data.calendar.days.length} days, ${commits} commits for ${login}.`);
