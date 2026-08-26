/**
 * v0.1 α scaffold — see RFC 001 §7.1, PRD §6.1
 *
 * Multi-agent tree. v0.1 renders a static nested `<ul>` so the layout,
 * connectors, and message-flow visual are reviewable without needing
 * the real session graph. v0.2 will source the tree from the session
 * store's parent/child relationships.
 */

type AgentNode = {
  readonly id: string;
  readonly name: string;
  readonly task: string;
  readonly children: ReadonlyArray<AgentNode>;
};

const MOCK_TREE: AgentNode = {
  id: 'root',
  name: 'planner',
  task: 'decompose: build user profile page',
  children: [
    {
      id: 'a',
      name: 'backend',
      task: 'GET /api/user/:id',
      children: [
        { id: 'a1', name: 'router', task: 'express route', children: [] },
        { id: 'a2', name: 'handler', task: 'pg query', children: [] },
      ],
    },
    {
      id: 'b',
      name: 'frontend',
      task: 'render profile card',
      children: [
        { id: 'b1', name: 'component', task: '<ProfileCard />', children: [] },
      ],
    },
  ],
};

export function AgentTeamPage(): React.ReactElement {
  return (
    <section className="page page-team">
      <h1>Agent team</h1>
      <p className="muted">Tree view of the agents in this session group.</p>
      <div className="card team-tree-card">
        <TreeNode node={MOCK_TREE} depth={0} />
      </div>
      <section className="card team-messages">
        <h2>Inter-agent messages</h2>
        <ul className="team-messages-list">
          <li>
            <span className="mono">planner → backend</span>: build GET
            /api/user/:id
          </li>
          <li>
            <span className="mono">planner → frontend</span>: render profile
            card
          </li>
          <li>
            <span className="mono">backend → planner</span>: contract agreed
          </li>
        </ul>
      </section>
    </section>
  );
}

type TreeNodeProps = { readonly node: AgentNode; readonly depth: number };

function TreeNode({ node, depth }: TreeNodeProps): React.ReactElement {
  return (
    <div
      className={`team-node team-node--depth-${depth}`}
      data-depth={depth}
    >
      <div className="team-node-card card">
        <strong>{node.name}</strong>
        <span className="mono muted"> — {node.task}</span>
      </div>
      {node.children.map((child) => (
        <TreeNode key={child.id} node={child} depth={depth + 1} />
      ))}
    </div>
  );
}
