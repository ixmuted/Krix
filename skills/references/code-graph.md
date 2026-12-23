# Code Graph Tools Reference

Structural codebase analysis powered by Krix's embedded TypeScript code-graph engine (persisted as `.json`/`.cgc` graphs in your sandbox — no external database required), plus `web_search`.

> **Availability:** All Code Graph tools are **opt-in** (disabled by default) and can be enabled in Krix Settings or API Key Settings. If a tool is not in your active tool list, do not call it — tell the user it can be enabled in Settings and fall back to `grep` / `get_file_contents`.

---

## Core Workflow

1. **Index once:** Call `add_code_to_graph` with a local sandbox repository path (e.g., after `git_clone`).
2. **Verify coverage:** Run `list_indexed_repositories` or `get_repository_stats` to confirm nodes and edges were built.
3. **Query structure:** Use `find_code` for symbol discovery, `analyze_code_relationships` for callers/callees/importers/hierarchies, and complexity/dead-code tools for refactor targets.
4. **Stay current:** Re-index or attach `watch_directory` after editing files so graph edges reflect the latest code.

Use Code Graph for structural questions (*"who calls this?"*, *"what breaks if I change this?"*, *"what is dead or overly complex?"*). Use `grep` or `search_code` for literal text or regex matches.

---

## Tool Index

| Group | Tools |
|---|---|
| **Indexing & Watchers** | `add_code_to_graph`, `add_package_to_graph`, `check_job_status`, `list_jobs`, `watch_directory`, `list_watched_paths`, `unwatch_directory`, `delete_repository` |
| **Search & Relationships** | `find_code`, `analyze_code_relationships`, `execute_cypher_query`, `visualize_graph_query` |
| **Complexity & Dead Code** | `find_dead_code`, `calculate_cyclomatic_complexity`, `find_most_complex_functions` |
| **Contexts & Bundles** | `list_indexed_repositories`, `get_repository_stats`, `list_graphs`, `discover_codegraph_contexts`, `switch_context`, `search_registry_bundles`, `load_bundle` |
| **Architecture & Evolution** | `generate_report`, `simulate_metrics`, `simulate_architectural_change`, `analyze_architectural_evolution` |
| **Framework & Web** | `find_java_spring_endpoints`, `find_java_spring_beans`, `find_datasource_nodes`, `web_search` |

---

## A. Indexing & Watchers

### `add_code_to_graph`
Scans a local sandbox directory and indexes files, symbols, imports, and call edges into the graph.
- `repo_path` (string, required): Path to the repository root inside the sandbox.
- `is_dependency` (boolean, default `false`): Mark indexed files as external dependencies.
- `graph_name` (string, optional): Target graph name.

### `add_package_to_graph`
Indexes a named package into the graph for a specified language.
- `package_name` (string, required), `language` (enum, required), `is_dependency` (boolean, default `true`), `graph_name` (optional).

### `check_job_status` / `list_jobs`
- `check_job_status`: `job_id` (string, required). Confirm final counts with `get_repository_stats`.
- `list_jobs`: `limit` (int, default `10`).

### `watch_directory` / `unwatch_directory` / `list_watched_paths`
Keeps the graph synchronized with live filesystem edits.
- `watch_directory`: `repo_path` (required).
- `unwatch_directory`: `repo_path` (required).
- `list_watched_paths`: No parameters.

### `delete_repository`
**Destructive.** Permanently removes a repository's nodes and edges from the graph. Confirm with the user before calling.
- `repo_name` (string, required), `graph_name` (optional).

---

## B. Search & Relationships

### `find_code`
Searches indexed symbols by name or pattern.
- `query` (string, required), `limit` (int, default `20`), `context` / `graph_name` / `repo_path` (optional).

### `analyze_code_relationships`
Traverses call, import, inheritance, and scope edges.
- `query_type` (enum, required): `find_callers`, `find_callees`, `find_all_callers`, `find_all_callees`, `find_importers`, `who_modifies`, `class_hierarchy`, `overrides`, `dead_code`, `call_chain`, `module_deps`, `variable_scope`, `find_complexity`, `find_functions_by_argument`, `find_functions_by_decorator`.
- `target` (string, required): Function, class, or symbol name.
- `depth` (int `1–20`, optional), `context` / `graph_name` / `repo_path` (optional).

```json
{ "query_type": "find_callers", "target": "registerSandboxTools" }
```

### `execute_cypher_query` / `visualize_graph_query`
Evaluates a built-in Cypher query subset directly against the embedded graph (no external Neo4j required).
- `cypher_query` (string, required), `graph_name` (optional).
- Confirm with the user before running mutating/delete Cypher queries.

---

## C. Complexity & Dead Code

- **`find_dead_code`**: Lists unreferenced functions/paths (`context`, `graph_name`, `repo_path` optional). Treat as candidates — exported APIs and dynamic framework entry points may appear unreferenced.
- **`calculate_cyclomatic_complexity`**: `function_name` (required); optional `path`, `graph_name`, `repo_path`.
- **`find_most_complex_functions`**: `limit` (int, default `10`); optional `context`, `graph_name`, `repo_path`.

---

## D. Contexts & Local Bundles

- **`list_indexed_repositories`**: Lists indexed repos (`graph_name` optional).
- **`get_repository_stats`**: Node/edge/label breakdown for `repo_name` (required).
- **`list_graphs`** / **`discover_codegraph_contexts`**: Lists saved graph files and contexts.
- **`switch_context`**: Switches active graph context (`context_path` required, `save` default `true`).
- **`search_registry_bundles`**: Searches local `.cgc`/`.json` bundle files in the sandbox and graph directory (`query`, `unique_only` optional).
- **`load_bundle`**: Loads a saved bundle (`bundle_name` required, `clear_existing` default `false` — confirm before clearing).

---

## E. Architecture & Evolution

- **`generate_report`**: Summarizes god nodes, complexity hotspots, and dependency clusters (`output_path`, `repo_path` optional).
- **`simulate_metrics`**: Computes coupling, cohesion, and circular-dependency metrics (`context`, `repo_path` optional).
- **`simulate_architectural_change`**: Simulates proposed graph mutations (`remove_node`, `remove_edge`, `add_edge`, `refactor_function`) against baseline metrics.
- **`analyze_architectural_evolution`**: Inspects `git log` history (`commits` default `50`) to highlight churn and technical-debt hotspots.

---

## F. Framework-Specific & Web Search

- **`find_java_spring_endpoints`**, **`find_java_spring_beans`**, **`find_datasource_nodes`**: Targeted scanners for Java/Spring and datastore-heavy codebases (`graph_name`, `repo_path` optional).
- **`web_search`**: `query` (string, required). Performs a quick web search returning titles, snippets, and URLs (up to 15 results, cached 5 minutes).

---

## Best Practices

- Always index the repository before querying; empty results usually mean the repo has not been indexed yet or a different `graph_name` is active.
- Prefer `analyze_code_relationships` over raw Cypher unless you need a custom projection.
- Confirm with the user before `delete_repository`, `load_bundle(clear_existing: true)`, or mutating Cypher queries.
