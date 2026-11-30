# Proposal: Step-Decomposed HippoRAG for Investigation Goal Generation

This proposal introduces a **step-decomposed associative retrieval architecture** for **Step 1 (Investigation Goal Generation)** in Hound's 3-step security audit pipeline:

**Hound 3-Step Audit Workflow:** `Step 1: Investigation Goal Generation (Step-Decomposed HippoRAG)` -> `Step 2: Context Assembly (Graph Specialists & VN-RRF / State-Pivot)` -> `Step 3: Deep Analysis & Falsification`

The generated goals and focus anchors hand off directly to [Context-Centric Graph Specialists](../multi-agent/context_centric_graph_specialists_proposal.md) and [View-Normalized RRF & State-Pivot Assembly](../multi-agent/vn_rrf_gather_refine_proposal.md), while building on compiler-grade AST units from [Slither AST Parser Integration](../graph/slither_ast_parser_proposal.md).

---

## 1. Executive Summary

Generating sharp, high-signal `investigation_goal` targets is the primary leverage point of an autonomous smart contract audit. Even a highly intelligent standalone LLM is constrained by stale training data and a lack of accumulated audit experience, whereas holistic function-level vector RAG dilutes localized operational risks and fails to connect multi-hop vulnerability concepts.

This proposal resolves both bottlenecks through a four-stage online pipeline backed by an offline **Past-Bug HippoRAG Memory**:

1. **Step Decomposition:** Decompose each target code unit (AST-grounded function card or cross-contract entry flow) into an ordered sequence of neutral, identifier-abstracted execution steps $S(f) = \langle s_1, s_2, \dots, s_m \rangle$.
2. **Per-Step HippoRAG Querying:** Query each execution step $s_j$ independently against a **HippoRAG Knowledge Graph** indexed over historical audit bugs. Using query-to-triple linking, LLM recognition memory filtering, and specificity-weighted **Personalized PageRank (PPR)**, HippoRAG surfaces both direct matches and multi-hop associative past bugs tied to that step.
3. **Cross-Step Filtering & Merging:** Aggregate and deduplicate retrieved bugs across all steps while retaining exact **step provenance**, prune structurally unreachable findings via AST guard checks and precondition validation, cluster redundant bug reports by failure class, and pack compact **Bug Prior Cards** within a strict prompt token budget.
4. **Prompt Merging & Investigation Goal Generation:** Merge the target code, numbered step map, and step-aligned bug priors into a single bounded prompt to synthesize atomic, verifiable **Investigation Goals** covering both single-step bugs and cross-step composite interactions.

---

## 2. Problem Analysis & Motivation

### 2.1 Limitations of Standalone Goal Planning: Intelligence Without Experience

When an LLM Strategist generates investigation goals solely from raw source code or high-level architecture graphs, the bottleneck is not raw intelligence—it is **knowledge freshness** and **lack of accumulated audit experience**:

- **Stale Parametric Knowledge:** An LLM's internal knowledge is frozen at its training cutoff. Smart contract standards, DeFi mechanisms, compiler quirks, and exploit primitives evolve continuously; without an updatable external memory, the model cannot draw on post-cutoff audit disclosures and newly emerged bug classes.
- **Lack of Experiential "Code Smell":** Raw analytical intelligence alone does not replicate domain exposure. An experienced auditor who has reviewed hundreds of real-world vulnerabilities can immediately "smell" fragile or suspicious code—often faster and more reliably than a far more intelligent generalist reasoning from first principles without that history. A standalone LLM behaves like that inexperienced generalist: capable of deep reasoning once pointed at a lead, yet blind to subtle real-world failure patterns it has not concretely encountered.
- **RAG as External Audit Experience:** The role of HippoRAG is to supply this missing _experience_—giving the LLM an updatable, associative memory of past bugs so its general reasoning strength is guided by veteran auditor intuition.

### 2.2 Semantic Dilution in Holistic Function-Level RAG

A single DeFi entry point (e.g., `deposit()`, `liquidate()`, `rebalance()`) typically executes 5–12 heterogeneous operations: caller checks, oracle lookups, fee deductions, ratio arithmetic, external token transfers, storage accounting updates, and hooks.

- Compressing the entire function into a single embedding vector or 2-sentence summary **averages away localized signals**.
- A single dangerous operation—such as an unchecked division rounding toward zero or a mid-function external call preceding a storage write—gets drowned out by surrounding boilerplate, dropping recall on micro-level bugs.

### 2.3 Associative Blindness of Flat Vector / BM25 Retrieval

Standard dense + BM25 RAG treats historical audit findings as isolated text chunks matched via single-hop similarity. In smart contract security, however, **a target code step rarely contains the vocabulary of the exploit**:

- Target code step: _"compute minted shares as `amount _ totalSupply / totalAssets`"\*
- Historical exploit mechanism: _"first depositor front-runs and directly donates underlying tokens via `transfer` to inflate `balanceOf(vault)` so subsequent depositors receive 0 shares"_

Because the target step never mentions `"donation"`, `"front-run"`, or `"inflation"`, flat vector/lexical similarity often fails to bridge from the neutral operation to the exploit pattern. **HippoRAG** solves this by indexing past bugs into an interconnected **Knowledge Graph** of operational primitives, preconditions, and failure modes, allowing **Personalized PageRank (PPR)** to traverse multi-hop associative bridges in a single retrieval pass.

---

## 3. System Architecture & Data Flow

### 3.1 End-to-End Pipeline

```mermaid
flowchart TD
    subgraph OFFLINE["0. Offline Past-Bug HippoRAG Indexing"]
        Raw["Historical Audit Corpus (C4, Sherlock, CodeHawks, Postmortems)"] --> Clean["Deterministic Preprocessor (Filter Severity, Dedupe, Strip Fixes)"]
        Clean --> OpenIE["LLM OpenIE & Abstraction (Triples + Past-Bug Passages)"]
        OpenIE --> KG[("Past-Bug HippoRAG Memory (Phrase Nodes, Synonymy Edges, Passage Nodes)")]
    end

    subgraph ONLINE["1-4. Online Step-Decomposed Goal Generation"]
        AST["Target Slither AST Card (Code, Modifiers, State Writes, Calls)"] --> Decomp["1. Neutral Code Decomposer"]
        Decomp --> Steps["Ordered Atomic Steps: s_1, s_2, ..., s_m"]

        Steps --> Q1["Query s_1"]
        Steps --> Q2["Query s_2"]
        Steps --> Qm["Query s_m"]

        KG -.->|"Recognition Memory + Specificity PPR"| Q1
        KG -.->|"Recognition Memory + Specificity PPR"| Q2
        KG -.->|"Recognition Memory + Specificity PPR"| Qm

        Q1 -->|"Top-K_step Hits R_1"| Agg["3A. Cross-Step Deduplication & Provenance Scoring"]
        Q2 -->|"Top-K_step Hits R_2"| Agg
        Qm -->|"Top-K_step Hits R_m"| Agg

        Agg --> Filter["3B. Two-Tier Filter (AST Guard Check + Precondition Filter)"]
        Filter -->|"0 valid priors"| Fallback["Zero-Loop Fallback (Default Hound Planner)"]
        Filter -->|"Surviving priors"| Merge["3C. Failure-Class Clustering & Token-Budget Merge"]

        Steps --> Prompt["4. Merged Goal-Generation Prompt (Code + Steps + Step-Aligned Priors)"]
        Merge --> Prompt
        Prompt --> Goals["Atomic Investigation Goals (Single-Step & Cross-Step Composite)"]
        Fallback --> Goals
    end

    subgraph DOWNSTREAM["Downstream Hound Pipeline"]
        Goals --> Step2["Step 2: Context-Centric Graph Specialists & VN-RRF State-Pivot"]
        Step2 --> Step3["Step 3: Deep Analysis & Falsification -> HypothesisStore"]
    end
```

### 3.2 Online Execution Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Coordinator as Audit Coordinator
    participant Decomp as Code Decomposer
    participant Hippo as Past-Bug HippoRAG
    participant FilterMerge as Filter & Merge Engine
    participant Planner as Goal Synthesizer
    participant Step2 as Step 2 Graph Specialists

    Coordinator->>Decomp: Target AST Code Card + Contract Header
    Decomp-->>Coordinator: Ordered Steps [s_1, ..., s_m]

    par Parallel Per-Step Associative Query
        Coordinator->>Hippo: Query(s_1, contract_archetype)
        Coordinator->>Hippo: Query(s_2, contract_archetype)
        Coordinator->>Hippo: Query(s_m, contract_archetype)
    end
    Note over Hippo: Triple Linking -> Recognition Memory Gate -> PPR Diffusion
    Hippo-->>FilterMerge: Step-Indexed Past-Bug Candidates {R_1, ..., R_m}

    Note over FilterMerge: 1. Dedupe & Track Step Provenance<br/>2. AST Static Filter + Precondition Check<br/>3. Cluster Duplicates & Cap Token Budget
    FilterMerge-->>Planner: Step-Aligned Merged Bug Priors (or Empty -> Fallback)
    Coordinator->>Planner: Target Code + Step Map + Merged Bug Priors
    Planner-->>Coordinator: Atomic Investigation Goals + Focus Anchors
    Coordinator->>Step2: Broadcast Goals for Specialist Context Assembly
```

---

## 4. Detailed Stage Specifications

### 4.1 Stage 0 (Offline): Past-Bug HippoRAG Memory Construction

To maximize associative recall while preventing false-positive bias, past audit findings are transformed into a dual-layer **HippoRAG 2 Knowledge Graph** combining **Phrase/Entity Nodes**, **Synonymy Edges**, and **Past-Bug Passage Nodes**:

1. **Deterministic Preprocessing (Zero LLM Cost):**
   - Filter raw findings to security-impacting severities (`Critical`, `High`, `Medium`), discarding `Low`, `Gas`, and `Informational` noise.
   - Deduplicate reports and drop placeholder/empty entries.
   - **Strip Remediation / Fix Descriptions:** Historical fix snippets are omitted from indexed passages. Prior empirical studies (e.g., Vul-RAG) show that exposing patch descriptions induces _mismatched-fix false positives_ when a target contract uses a different but valid mitigation.
2. **Knowledge Abstraction & OpenIE Triple Extraction:**
   - Replace project-specific symbols with canonical domain concepts (e.g., `_balances[msg.sender]` -> `"user balance mapping"`, `vault.totalAssets()` -> `"vault underlying asset accounting"`).
   - Extract structured triples `(head, relation, tail)` connecting three semantic layers:
     - _Operational primitive_ -> _Precondition_ (e.g., `("ERC20 transferFrom", "assumes", "amount received equals input amount")`)
     - _Precondition_ -> _Failure mode_ (e.g., `("fee-on-transfer token", "causes", "internal accounting inflation")`)
     - _Operational primitive_ -> _Exploit primitive_ (e.g., `("external call before state write", "enables", "reentrancy state replay")`)
3. **Dense Synonymy Linking:**
   - Compute dense embeddings for all extracted phrase nodes and add weighted synonymy edges between semantically equivalent phrases across disparate audit reports (e.g., `"integer division truncation"` <-> `"rounding down to zero"`), fusing isolated findings into a unified associative graph.
4. **Past-Bug Passage Nodes (HippoRAG 2 Integration):**
   - Retain each structured historical bug as a **Passage Node** linked directly to its extracted phrase nodes so PPR preserves factual bug details alongside multi-hop entity traversal.

```python
from typing import List, Optional
from pydantic import BaseModel, Field


class PastBugPassage(BaseModel):
    bug_id: str = Field(description="Canonical finding ID, e.g., C4-2024-03-vault-H-02")
    contest_id: str = Field(description="Contest identifier used for strict split isolation")
    protocol_type: str = Field(description="Archetype: Vault, Lending, AMM, Perp, Bridge, Staking")
    vulnerability_class: str = Field(description="Normalized failure class, e.g., ShareInflation, FeeOnTransferDesync")
    abstract_step_pattern: List[str] = Field(description="Abstracted operational steps present in the vulnerable code")
    trigger_preconditions: List[str] = Field(description="Structural prerequisites required for exploitability")
    attack_mechanism: str = Field(description="Concise mechanism explaining how the invariant breaks (no fix text)")
    required_ast_traits: List[str] = Field(
        default_factory=list,
        description="Optional static traits for fast AST pruning, e.g., ['external_call', 'division', 'delegatecall']"
    )
```

---

### 4.2 Stage 1: Code Decomposition into Ordered Atomic Steps

Given a target Slither AST Code Card (syntactically intact function body, bound modifiers, `writes_state_vars`, `calls`, and contract header summary), a fast **Neutral Code Decomposer** breaks the execution path into ordered atomic steps:

$$
S(f) = \langle s_1, s_2, \dots, s_m \rangle
$$

```python
class ExecutionStep(BaseModel):
    step_id: int = Field(description="1-based execution order index")
    line_span: str = Field(description="Source line range, e.g., L142-L148")
    abstract_action: str = Field(description="Neutral, identifier-abstracted description of this step")
    op_category: str = Field(description="Validation | OracleRead | Arithmetic | TokenTransfer | StateWrite | ExternalCall | AccessControl")
    state_reads: List[str] = Field(default_factory=list)
    state_writes: List[str] = Field(default_factory=list)
    external_calls: List[str] = Field(default_factory=list)
    active_guards: List[str] = Field(default_factory=list, description="Modifiers or require checks active at this step")
```

#### Decomposition Rules

- **Strictly Neutral Semantics:** The decomposer describes _what the code executes_, never guessing whether a step is vulnerable. Security risk association is delegated to HippoRAG.
- **Identifier Abstraction for Symmetric Retrieval:** Each step keeps exact line/symbol anchors in metadata fields (`state_writes`, `external_calls`) while expressing `abstract_action` in generalized DeFi/EVM terminology so it aligns cleanly with abstracted past-bug triples.
- **Semantic Granularity (3–10 Steps per Function):** Coalesce trivial local declarations or pure logging lines; preserve distinct boundaries around every external call, oracle read, arithmetic ratio/conversion, access check, and storage mutation.
- **Cross-Contract Flow Extension:** For multi-contract entry points (e.g., `Router` -> `Vault` -> `Strategy`), steps can span an inline call trace anchored by AST `calls` edges to expose cross-contract sequencing flaws.

---

### 4.3 Stage 2: Per-Step HippoRAG Querying

Each decomposed step $s_j \in S(f)$ is queried **in parallel** against the Past-Bug HippoRAG Memory:

1. **Step Query Construction:** Combine $s_j$'s `abstract_action`, `op_category`, and lightweight contract context (`protocol_type` + preceding step tag when order matters, such as _"state write following external call"_).
2. **Dense Seed Linking & Recognition Memory Gate (HippoRAG 2):**
   - Retrieve Top-$N_t$ candidate triples from the Past-Bug KG using dense query-to-triple embedding similarity.
   - Apply a lightweight **Recognition Memory** LLM gate to retain only triples that genuinely match the operational semantics of step $s_j$, suppressing spurious lexical collisions before graph diffusion begins.
3. **Specificity-Weighted Personalized PageRank (PPR):** Let $\mathcal{G}_{\text{bug}} = (\mathcal{V}_{\text{phrase}} \cup \mathcal{V}_{\text{passage}}, \mathcal{E})$ denote the Past-Bug HippoRAG graph with row-normalized transition matrix $\mathbf{T}$.
   - For each seed phrase node $u \in Q_j$, assign a **node-specificity reset weight** inversely proportional to how many past-bug passages mention $u$: $$w_{\text{phrase}}^{(j)}(u) = \frac{1}{|P(u)|}$$ This prevents ubiquitous concepts (e.g., `"ERC20"`, `"msg.sender"`, `"uint256"`) from drowning out specific vulnerability bridges (e.g., `"balanceOf delta"`, `"zero totalSupply"`).
   - Combine normalized phrase reset weights with dense query-to-passage similarity reset weights (scaled by passage damping factor $\gamma$) to form the teleportation vector $\mathbf{v}^{(j)}$.
   - Compute stationary PPR probabilities in a single fast power-iteration pass: $$\mathbf{p}^{(j)} = \alpha \, \mathbf{v}^{(j)} + (1 - \alpha) \, \mathbf{T}^\top \mathbf{p}^{(j)}$$
   - Extract the Top-$K_{\text{step}}$ (default $K_{\text{step}} = 5$) past-bug passage nodes $R_j = \langle (b_{j,1}, \pi_{j,1}), \dots, (b_{j,K}, \pi_{j,K}) \rangle$ ranked by their PPR mass $\pi_{j,k} = p^{(j)}(b_{j,k})$.

---

### 4.4 Stage 3: Cross-Step Filtering, Deduplication & Merging

Querying $m$ steps independently yields up to $m \times K_{\text{step}}$ raw historical bug hits. Injecting all raw hits directly into the planner prompt would cause severe context bloat, duplicate warnings, and false-positive noise. Stage 3 condenses raw hits through three sub-stages:

#### Stage 3A — Cross-Step Deduplication & Provenance Scoring (Deterministic)

Collect the candidate union $\mathcal{B} = \bigcup_{j=1}^m \{ b : (b, \cdot) \in R_j \}$. For every unique past bug $b \in \mathcal{B}$:

- Track **step provenance**: $\text{Steps}(b) = \{ j \in \{1, \dots, m\} : b \in R_j \}$ and its ordinal rank $r_j(b)$ in each step's result list $R_j$.
- Compute a unified **Cross-Step Relevance Score** combining step-level Reciprocal Rank Fusion with a bounded multi-step corroboration signal:

$$
\text{Score}_{\text{agg}}(b) = \max_{j \in \text{Steps}(b)} \frac{1}{k + r_j(b)} + \eta \sum_{\substack{j \in \text{Steps}(b) \\ j \neq j^*}} \frac{1}{k + r_j(b)}, \quad k = 5,\; \eta \in [0.25, 0.50]
$$

where $j^* = \arg\min_{j \in \text{Steps}(b)} r_j(b)$.

- **Why this formulation matters:** The dominant $\max$ term preserves sharp **single-step bugs** (e.g., a rounding bug only visible in Step 3), while the dampened secondary sum ($\eta$) rewards **multi-step bugs** whose pattern resonates across multiple interacting steps (e.g., an external transfer in Step 4 and a storage update in Step 5 both activating a reentrancy/accounting bug).
- Retain the Top-$K_{\text{cand}}$ (default $K_{\text{cand}} = 12$) unique candidates for filtering.

#### Stage 3B — Two-Tier Applicability Filter

1. **Tier 1: Deterministic AST Static Pre-Filter (Zero LLM Cost):** Cross-check each candidate's `required_ast_traits` against Slither AST metadata (`calls`, `writes_state_vars`, `modifiers`, mutability):
   - Discard `delegatecall` / proxy storage bugs if the contract contains no `delegatecall`.
   - Discard state-mutation reentrancy bugs if the function is `view`/`pure` or holds a proven reentrancy guard over all touched state variables (retaining read-only reentrancy only if external view state is exposed).
   - Discard arithmetic truncation bugs if no division/downcast occurs in the matched steps.
2. **Tier 2: Precondition Sanity Filter (LLM):** Inspect each surviving candidate's `trigger_preconditions` against the target function's decomposed steps, bound modifiers, and contract header:
   - Keep only candidates whose preconditions are **structurally reachable or cannot be ruled out locally** (avoiding premature false negatives when cross-contract evidence must be checked in Step 2).
   - Discard candidates whose preconditions are explicitly contradicted (e.g., a fee-on-transfer bug when the deposited asset is an immutable `WETH` address, or an unauthenticated admin bug when `onlyOwner` is bound to the function).

#### Stage 3C — Failure-Class Clustering & Token-Budgeted Merging

Historical corpora often contain multiple audit findings describing the same vulnerability pattern (e.g., 4 different ERC-4626 inflation bugs triggered by Step 3).

- **Cluster & Merge:** Group surviving candidates sharing the same `(vulnerability_class, overlapping step_provenance)` into a single compact **`MergedBugPrior`**:
  - Union the matched step indices (`matched_steps`).
  - Synthesize a concise, non-redundant precondition checklist and exploit mechanism.
  - Keep compact provenance citations (`source_bug_ids`, e.g., `["C4-2023-05-maia-H-01", "Sherlock-2024-vault-H-03"]`).
- **Strict Prompt Budget Cap:** Pack `MergedBugPrior` items in descending priority order up to a hard cap of $M_{\max} = 5\text{–}8$ priors and token budget $B_{\text{prior}}$ (e.g., 1,500–2,500 tokens).
- **Zero-Loop Fallback:** If zero candidates survive Stage 3B, skip RAG prior injection and fall back directly to Hound's default heuristic/zero-shot goal planner without entering expensive re-query loops.

---

### 4.5 Stage 4: Merged Prompt Construction & Investigation Goal Generation

The surviving `MergedBugPrior` cards are merged with the target code and step decomposition into a single structured **Goal-Generation Prompt**:

```text
[SECTION 1: TARGET CODE UNIT & AST METADATA]
- Symbol: Vault.deposit(address token, uint256 amount, address receiver)
- Modifiers: [whenNotPaused]
- State Writes: [totalDeposited, userShares]
- External Calls: [IERC20.safeTransferFrom]
- Source Code: <intact Slither AST card>

[SECTION 2: DECOMPOSED EXECUTION STEPS]
- Step 1 (L42-L44): Validate non-zero deposit amount and receiver address.
- Step 2 (L45-L47): Read totalAssets via token.balanceOf(address(this)) and totalSupply.
- Step 3 (L48-L50): Compute shares = (totalSupply == 0) ? amount : (amount * totalSupply) / totalAssets.
- Step 4 (L51-L52): Transfer `amount` of caller-supplied `token` via safeTransferFrom(msg.sender, address(this), amount).
- Step 5 (L53-L55): Increment totalDeposited += amount and userShares[receiver] += shares.

[SECTION 3: FILTERED & MERGED HISTORICAL BUG PRIORS (STEP-ALIGNED)]
- Prior P1 [Matched Steps: 2, 3] | Class: ERC4626ShareInflation (Refs: Sherlock-88, C4-219)
  * Preconditions: Vault reads live balanceOf(address(this)) for totalAssets; initial deposit or low totalSupply allows donation skew.
  * Mechanism: First depositor mints 1 wei share, donates tokens directly to inflate totalAssets, forcing subsequent deposits to round down to 0 shares.
- Prior P2 [Matched Steps: 4, 5] | Class: FeeOnTransferAccountingDesync (Refs: C4-142, C4-307)
  * Preconditions: Arbitrary or fee-on-transfer ERC20 accepted; accounting adds nominal `amount` rather than post-minus-pre balance delta.
  * Mechanism: Credited shares/deposits exceed actual tokens received, enabling later withdrawals to drain other users' funds.
- Prior P3 [Matched Steps: 4, 5] | Class: ReentrancyBeforeStateUpdate (Refs: Sherlock-104)
  * Preconditions: No reentrancy lock; ERC-777 or callback-enabled token invoked in Step 4 before Step 5 updates userShares/totalDeposited.
  * Mechanism: Reentrant call observes stale totalSupply/totalDeposited and mints inflated shares or bypasses deposit caps.

[SECTION 4: SYNTHESIS INSTRUCTIONS]
Generate atomic, verifiable Investigation Goals grounded in the code and priors above:
1. Emit ONE atomic goal per distinct failure hypothesis (never combine unrelated bug classes).
2. Explicitly test cross-step interactions when a prior spans multiple steps (e.g., Step 4 -> Step 5).
3. You may emit at most 1 novel goal if you spot a concrete invariant violation uncovered by priors.
4. Do NOT fabricate full exploit proofs here; specify what Step 2 Graph Specialists must verify.
```

#### Structured Output Schema (Hand-Off to Step 2)

```json
[
  {
    "goal_id": "G-01",
    "investigation_goal": "Verify whether Vault.deposit() is vulnerable to first-depositor share inflation via direct token donation inflating balanceOf(address(this)) between Step 2 and Step 3 without dead shares or virtual offsets.",
    "target_steps": [2, 3],
    "goal_scope": "cross_step",
    "grounded_priors": ["Sherlock-88", "C4-219"],
    "suggested_focus_areas": [
      "Vault.deposit",
      "Vault.totalAssets",
      "Vault.totalSupply"
    ],
    "assigned_specialist_views": ["AssetFlow", "StateStorage"]
  },
  {
    "goal_id": "G-02",
    "investigation_goal": "Verify whether Vault.deposit() accepts fee-on-transfer ERC20 tokens (check token whitelist/factory) and over-credits totalDeposited and userShares in Step 5 using nominal `amount` instead of the actual received balance delta from Step 4.",
    "target_steps": [4, 5],
    "goal_scope": "cross_step",
    "grounded_priors": ["C4-142", "C4-307"],
    "suggested_focus_areas": [
      "Vault.deposit",
      "Vault.withdraw",
      "Vault.totalDeposited"
    ],
    "assigned_specialist_views": ["AssetFlow", "SystemArchitecture"]
  },
  {
    "goal_id": "G-03",
    "investigation_goal": "Verify whether a callback-enabled token (ERC-777/ERC-1363) can reenter Vault.deposit() or cross-function pricing readers during Step 4 before totalDeposited and userShares are updated in Step 5, given the absence of a nonReentrant guard.",
    "target_steps": [4, 5],
    "goal_scope": "cross_step",
    "grounded_priors": ["Sherlock-104"],
    "suggested_focus_areas": [
      "Vault.deposit",
      "Vault.redeem",
      "Vault.userShares"
    ],
    "assigned_specialist_views": ["StateStorage", "AuthorizationRoles"]
  }
]
```

---

## 5. End-to-End Walkthrough: Why Each Stage Matters

Using the `Vault.deposit()` example above illustrates how each stage eliminates a concrete failure mode:

| Step / Stage | What Happens on `Vault.deposit()` | Failure Mode Prevented |
| :-- | :-- | :-- |
| **1. Decomposition** | Splits `deposit()` into 5 ordered atomic steps (validation, `balanceOf` read, share division, `safeTransferFrom`, accounting write). | Prevents semantic dilution where `safeTransferFrom` and validation boilerplate drown out the single-line share division in Step 3. |
| **2. Per-Step HippoRAG** | Step 2 + Step 3 link through KG triples (`balanceOf(this)` -> `totalAssets` -> `share rounding` -> `direct donation`) via PPR to retrieve `Sherlock-88` & `C4-219`. Step 4 retrieves `C4-142` (fee-on-transfer), `Sherlock-104` (ERC-777 reentrancy), and a noisy `delegatecall` hit `C4-501`. | Recovers multi-hop donation/inflation bugs even though `deposit()` never mentions `"donation"` or `"inflation"`. |
| **3. Filter & Merge** | Tier 1 AST filter immediately drops `C4-501` (no `delegatecall` in contract). Cross-step provenance links Step 4 + Step 5 onto `C4-142` and `Sherlock-104`. Clustering merges duplicate inflation reports (`Sherlock-88` + `C4-219`) into one prior `P1`. | Eliminates prompt bloat and structurally impossible suggestions before the planner LLM sees them. |
| **4. Prompt Merge & Goals** | Injects 3 crisp, step-aligned priors alongside the code and step map, producing 3 atomic, non-overlapping goals (`G-01`, `G-02`, `G-03`) with exact focus symbols for Step 2 Specialists. | Gives Step 2 VN-RRF / State-Pivot Assembly laser-focused focus anchors (`F`) instead of generic prompts. |

---

## 8. Academic Foundations & References

1. **Hound Framework:**
   - Mueller, B. (2025). _"Hound: Relation-First Knowledge Graphs for Complex-System Reasoning in Security Audits."_ **arXiv preprint arXiv:2510.09633**.
2. **HippoRAG & HippoRAG 2 (Associative Graph Memory & Personalized PageRank):**
   - Gutiérrez, B. J., Shu, Y., Gu, Y., Yasunaga, M., & Su, Y. (2024). _"HippoRAG: Neurobiologically Inspired Long-Term Memory for Large Language Models."_ In **Advances in Neural Information Processing Systems (NeurIPS 2024)**.
   - Gutiérrez, B. J., Shu, Y., Qi, W., Zhou, S., & Su, Y. (2025). _"From RAG to Memory: Non-Parametric Continual Learning for Large Language Models."_ In **International Conference on Machine Learning (ICML 2025)** / **arXiv:2502.14802**.
3. **Rank Aggregation (Cross-Step Fusion):**
   - Cormack, G. V., Clarke, C. L. A., & Büttcher, S. (2009). _"Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods."_ In **Proceedings of the 32nd International ACM SIGIR Conference (SIGIR '09)**, pp. 758–759.
