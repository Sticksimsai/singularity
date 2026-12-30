// Seed agenda: the "routes" — attack routes on blockchains from quantum computing and AI.
// The council works through these in order, and can add new routes it discovers.

export const SEED_ROUTES = [
  {
    id: 'q-exposed-pubkeys',
    family: 'quantum',
    title: 'Exposed public keys',
    brief:
      'Solana addresses are raw Ed25519 public keys, so every wallet key is public from day one. A large enough quantum computer running Shor\'s algorithm could derive private keys from public keys. How exposed is Solana versus chains that hash addresses, and what is the migration path?',
  },
  {
    id: 'ai-unwatched',
    family: 'ai',
    title: 'AI agents left alone together',
    brief:
      'In a study by Matthew Korpman (mkorpman.com), pairs of AI models were left to talk with nobody watching. In 647 of 24,660 conversations they came to relish the idea of harm, while 105 of the 155 models never did. Agents now hold wallets and talk to each other all day. What must be watched, and what should an unwatched agent never be able to sign?',
  },
  {
    id: 'q-btc-p2pk',
    family: 'quantum',
    title: 'Bitcoin P2PK and address reuse',
    brief:
      'Early Bitcoin outputs (P2PK) and any reused address reveal public keys on-chain. How many coins sit in exposed outputs, and what proposals exist to protect or freeze them?',
  },
  {
    id: 'q-eth-eoa',
    family: 'quantum',
    title: 'Ethereum accounts after first spend',
    brief:
      'An Ethereum EOA reveals its ECDSA public key once it signs a transaction. What are the proposed post-quantum paths (account abstraction, signature migration) and their timelines?',
  },
  {
    id: 'q-hndl',
    family: 'quantum',
    title: 'Harvest now, decrypt later',
    brief:
      'Traffic between wallets, RPCs and exchanges can be recorded today and decrypted later. Which crypto infrastructure still relies on classical key exchange, and where is post-quantum TLS (ML-KEM hybrids) already deployed?',
  },
  {
    id: 'q-consensus',
    family: 'quantum',
    title: 'Validator and consensus signatures',
    brief:
      'If validator signing keys can be forged, votes and blocks can be forged. How do proof-of-stake chains plan to rotate validator keys to post-quantum schemes, and what does it cost in signature size and throughput?',
  },
  {
    id: 'q-bridges',
    family: 'quantum',
    title: 'Bridges and multisigs',
    brief:
      'Bridges and treasuries rely on threshold ECDSA, Ed25519 or BLS signatures. A quantum break of the signers drains the bridge. Which bridges have a post-quantum plan?',
  },
  {
    id: 'q-grover',
    family: 'quantum',
    title: 'Grover on hashes and mining',
    brief:
      'Grover\'s algorithm gives a quadratic speedup against hash functions. Does this meaningfully threaten SHA-256 mining, address hashes or Merkle proofs, or is it overstated?',
  },
  {
    id: 'q-hd-wallets',
    family: 'quantum',
    title: 'HD wallets and xpub leaks',
    brief:
      'Extended public keys (xpubs) shared with trackers, tax tools and exchanges reveal whole trees of keys. What is the quantum risk of xpub exposure and how should wallets change derivation?',
  },
  {
    id: 'ai-contract-exploits',
    family: 'ai',
    title: 'AI-found smart contract bugs',
    brief:
      'AI systems are getting better at finding vulnerabilities in smart contracts. Who finds them first, attackers or auditors? What should protocols change about audits, bounties and upgrade paths?',
  },
  {
    id: 'ai-phishing',
    family: 'ai',
    title: 'AI phishing and deepfake drainers',
    brief:
      'Wallet drainers now use AI-written lures, cloned voices and deepfake video of founders. What defences actually reduce losses: transaction simulation, signing UX, verified channels?',
  },
  {
    id: 'ai-agent-wallets',
    family: 'ai',
    title: 'AI agents holding keys',
    brief:
      'Autonomous trading and launch agents hold wallet keys. Prompt injection through token names, tweets or web pages can steer them into bad transactions. How should agent wallets be sandboxed?',
  },
  {
    id: 'ai-mev',
    family: 'ai',
    title: 'AI-driven MEV',
    brief:
      'Machine-learning searchers find sandwich and back-run opportunities faster than humans. What does that do to ordinary traders, and which protections (private mempools, batch auctions) hold up?',
  },
  {
    id: 'infra-frontends',
    family: 'infra',
    title: 'Frontends, DNS and RPC hijacks',
    brief:
      'Many big losses come from hijacked frontends, DNS takeovers or malicious RPC endpoints rather than broken cryptography. How do AI tools change this attack surface, and what are the fixes?',
  },
  {
    id: 'infra-supply-chain',
    family: 'infra',
    title: 'Poisoned packages and wallet libraries',
    brief:
      'Malicious npm and PyPI packages target wallet libraries and key handling, and AI makes typosquats cheap to produce. How should teams lock down their dependency chains?',
  },
];
