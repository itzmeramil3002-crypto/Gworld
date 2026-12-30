import type { ExternalSourceStatus, LiveDatabaseRecord, ReferenceDrug } from '../src/types';

const ALLOWED_HOSTS = new Set([
  'eutils.ncbi.nlm.nih.gov',
  'rest.ensembl.org',
  'rest.uniprot.org',
  'api.platform.opentargets.org',
  'pubchem.ncbi.nlm.nih.gov',
]);

const REQUEST_TIMEOUT_MS = 4000;
const CACHE_TTL_MS = 15 * 60 * 1000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const apiCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const hit = apiCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    apiCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T): void {
  if (apiCache.size > 200) {
    const firstKey = apiCache.keys().next().value;
    if (firstKey) apiCache.delete(firstKey);
  }
  apiCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

async function safeFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked outbound host: ${parsed.hostname}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(parsed.toString(), {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Gworld-Genomics/1.0 (bioinformatics research tool)',
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${parsed.hostname}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchNcbiGenes(query: string): Promise<{
  items: LiveDatabaseRecord['ncbiGenes'];
  status: ExternalSourceStatus;
}> {
  const started = Date.now();
  const cleanQuery = query.trim().slice(0, 60);
  const viewUrl = `https://www.ncbi.nlm.nih.gov/gene/?term=${encodeURIComponent(cleanQuery + ' human')}`;
  if (!cleanQuery) {
    return {
      items: [],
      status: { source: 'NCBI', status: 'empty', recordCount: 0, query: cleanQuery, latencyMs: 0, url: viewUrl },
    };
  }

  const cacheKey = `ncbi-gene:${cleanQuery.toLowerCase()}`;
  const cached = getCached<LiveDatabaseRecord['ncbiGenes']>(cacheKey);
  if (cached) {
    return {
      items: cached,
      status: {
        source: 'NCBI',
        status: cached.length > 0 ? 'ok' : 'empty',
        recordCount: cached.length,
        query: cleanQuery,
        latencyMs: Date.now() - started,
        url: viewUrl,
      },
    };
  }

  try {
    const term = `${cleanQuery}[Gene Name] AND Homo sapiens[Organism]`;
    const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=gene&term=${encodeURIComponent(term)}&retmode=json&retmax=3`;
    let searchData = await safeFetchJson<{ esearchresult?: { idlist?: string[] } }>(searchUrl);
    let ids = searchData.esearchresult?.idlist ?? [];

    if (ids.length === 0) {
      const broadUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=gene&term=${encodeURIComponent(cleanQuery + ' AND Homo sapiens[Organism]')}&retmode=json&retmax=3`;
      searchData = await safeFetchJson<{ esearchresult?: { idlist?: string[] } }>(broadUrl);
      ids = searchData.esearchresult?.idlist ?? [];
    }

    if (ids.length === 0) {
      setCached(cacheKey, []);
      return {
        items: [],
        status: { source: 'NCBI', status: 'empty', recordCount: 0, query: cleanQuery, latencyMs: Date.now() - started, url: viewUrl },
      };
    }

    const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=gene&id=${encodeURIComponent(ids.join(','))}&retmode=json`;
    const summaryData = await safeFetchJson<{ result?: Record<string, Record<string, unknown>> }>(summaryUrl);
    const items: LiveDatabaseRecord['ncbiGenes'] = [];
    for (const id of ids) {
      const rec = summaryData.result?.[id];
      if (!rec) continue;
      items.push({
        uid: id,
        name: String(rec.name ?? cleanQuery),
        description: String(rec.description ?? ''),
        chromosome: String(rec.chromosome ?? ''),
        summary: String(rec.summary ?? '').slice(0, 420),
        url: `https://www.ncbi.nlm.nih.gov/gene/${encodeURIComponent(id)}`,
      });
    }
    setCached(cacheKey, items);
    return {
      items,
      status: {
        source: 'NCBI',
        status: items.length > 0 ? 'ok' : 'empty',
        recordCount: items.length,
        query: cleanQuery,
        latencyMs: Date.now() - started,
        url: items[0]?.url ?? viewUrl,
      },
    };
  } catch {
    return {
      items: [],
      status: { source: 'NCBI', status: 'error', recordCount: 0, query: cleanQuery, latencyMs: Date.now() - started, url: viewUrl },
    };
  }
}

export async function fetchClinVarVariants(query: string): Promise<{
  items: LiveDatabaseRecord['clinvarVariants'];
  status: ExternalSourceStatus;
}> {
  const started = Date.now();
  const cleanQuery = query.trim().slice(0, 60);
  const viewUrl = `https://www.ncbi.nlm.nih.gov/clinvar/?term=${encodeURIComponent(cleanQuery)}`;
  if (!cleanQuery) {
    return {
      items: [],
      status: { source: 'ClinVar', status: 'empty', recordCount: 0, query: cleanQuery, latencyMs: 0, url: viewUrl },
    };
  }

  const cacheKey = `clinvar:${cleanQuery.toLowerCase()}`;
  const cached = getCached<LiveDatabaseRecord['clinvarVariants']>(cacheKey);
  if (cached) {
    return {
      items: cached,
      status: {
        source: 'ClinVar',
        status: cached.length > 0 ? 'ok' : 'empty',
        recordCount: cached.length,
        query: cleanQuery,
        latencyMs: Date.now() - started,
        url: viewUrl,
      },
    };
  }

  try {
    const searchTerm = /^rs\d+/i.test(cleanQuery)
      ? cleanQuery
      : `${cleanQuery}[gene] AND pathogenic[clinsig]`;
    const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=clinvar&term=${encodeURIComponent(searchTerm)}&retmode=json&retmax=5`;
    let searchData = await safeFetchJson<{ esearchresult?: { idlist?: string[] } }>(searchUrl);
    let ids = searchData.esearchresult?.idlist ?? [];

    if (ids.length === 0) {
      const fallbackUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=clinvar&term=${encodeURIComponent(cleanQuery)}&retmode=json&retmax=5`;
      searchData = await safeFetchJson<{ esearchresult?: { idlist?: string[] } }>(fallbackUrl);
      ids = searchData.esearchresult?.idlist ?? [];
    }

    if (ids.length === 0) {
      setCached(cacheKey, []);
      return {
        items: [],
        status: { source: 'ClinVar', status: 'empty', recordCount: 0, query: cleanQuery, latencyMs: Date.now() - started, url: viewUrl },
      };
    }

    const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=clinvar&id=${encodeURIComponent(ids.join(','))}&retmode=json`;
    const summaryData = await safeFetchJson<{ result?: Record<string, Record<string, unknown>> }>(summaryUrl);
    const items: LiveDatabaseRecord['clinvarVariants'] = [];
    for (const id of ids) {
      const rec = summaryData.result?.[id];
      if (!rec) continue;
      const germline = rec.germline_classification as { description?: string; trait_set?: Array<{ trait_name?: string }> } | undefined;
      const clinicalSigLegacy = rec.clinical_significance as { description?: string } | undefined;
      const traitSet = (germline?.trait_set ?? rec.trait_set) as Array<{ trait_name?: string }> | undefined;
      const genes = rec.genes as Array<{ symbol?: string }> | undefined;
      items.push({
        uid: id,
        title: String(rec.title ?? ''),
        clinicalSignificance: String(germline?.description ?? clinicalSigLegacy?.description ?? 'Reviewed in ClinVar'),
        traits: (traitSet ?? []).map((t) => String(t.trait_name ?? '')).filter(Boolean).slice(0, 4),
        gene: String(genes?.[0]?.symbol ?? cleanQuery),
        url: `https://www.ncbi.nlm.nih.gov/clinvar/variation/${encodeURIComponent(id)}/`,
      });
    }
    setCached(cacheKey, items);
    return {
      items,
      status: {
        source: 'ClinVar',
        status: items.length > 0 ? 'ok' : 'empty',
        recordCount: items.length,
        query: cleanQuery,
        latencyMs: Date.now() - started,
        url: viewUrl,
      },
    };
  } catch {
    return {
      items: [],
      status: { source: 'ClinVar', status: 'error', recordCount: 0, query: cleanQuery, latencyMs: Date.now() - started, url: viewUrl },
    };
  }
}

export async function fetchEnsemblGene(symbol: string): Promise<{
  item: LiveDatabaseRecord['ensemblInfo'];
  status: ExternalSourceStatus;
}> {
  const started = Date.now();
  const cleanSymbol = symbol.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const viewUrl = `https://www.ensembl.org/Homo_sapiens/Gene/Summary?g=${encodeURIComponent(cleanSymbol)}`;
  if (!cleanSymbol) {
    return {
      item: null,
      status: { source: 'Ensembl', status: 'empty', recordCount: 0, query: cleanSymbol, latencyMs: 0, url: viewUrl },
    };
  }

  const cacheKey = `ensembl:${cleanSymbol.toLowerCase()}`;
  const cached = getCached<LiveDatabaseRecord['ensemblInfo']>(cacheKey);
  if (cached) {
    return {
      item: cached,
      status: {
        source: 'Ensembl',
        status: 'ok',
        recordCount: 1,
        query: cleanSymbol,
        latencyMs: Date.now() - started,
        url: cached.url,
      },
    };
  }

  try {
    const url = `https://rest.ensembl.org/lookup/symbol/homo_sapiens/${encodeURIComponent(cleanSymbol)}?content-type=application/json`;
    const data = await safeFetchJson<Record<string, unknown>>(url);
    const id = String(data.id ?? '');
    if (!id) {
      return {
        item: null,
        status: { source: 'Ensembl', status: 'empty', recordCount: 0, query: cleanSymbol, latencyMs: Date.now() - started, url: viewUrl },
      };
    }
    const item: NonNullable<LiveDatabaseRecord['ensemblInfo']> = {
      id,
      displayName: String(data.display_name ?? cleanSymbol),
      description: String(data.description ?? ''),
      biotype: String(data.biotype ?? ''),
      chromosome: String(data.seq_region_name ?? ''),
      start: Number(data.start ?? 0),
      end: Number(data.end ?? 0),
      strand: Number(data.strand ?? 1),
      url: `https://www.ensembl.org/Homo_sapiens/Gene/Summary?g=${encodeURIComponent(id)}`,
    };
    setCached(cacheKey, item);
    return {
      item,
      status: {
        source: 'Ensembl',
        status: 'ok',
        recordCount: 1,
        query: cleanSymbol,
        latencyMs: Date.now() - started,
        url: item.url,
      },
    };
  } catch {
    return {
      item: null,
      status: { source: 'Ensembl', status: 'error', recordCount: 0, query: cleanSymbol, latencyMs: Date.now() - started, url: viewUrl },
    };
  }
}

export async function fetchUniprotProtein(symbol: string): Promise<{
  item: LiveDatabaseRecord['uniprotInfo'];
  status: ExternalSourceStatus;
}> {
  const started = Date.now();
  const cleanSymbol = symbol.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const viewUrl = `https://www.uniprot.org/uniprotkb?query=gene_exact:${encodeURIComponent(cleanSymbol)}+AND+organism_id:9606`;
  if (!cleanSymbol) {
    return {
      item: null,
      status: { source: 'UniProt', status: 'empty', recordCount: 0, query: cleanSymbol, latencyMs: 0, url: viewUrl },
    };
  }

  const cacheKey = `uniprot:${cleanSymbol.toLowerCase()}`;
  const cached = getCached<LiveDatabaseRecord['uniprotInfo']>(cacheKey);
  if (cached) {
    return {
      item: cached,
      status: {
        source: 'UniProt',
        status: 'ok',
        recordCount: 1,
        query: cleanSymbol,
        latencyMs: Date.now() - started,
        url: cached.url,
      },
    };
  }

  try {
    const query = `gene_exact:${cleanSymbol} AND organism_id:9606 AND reviewed:true`;
    const url = `https://rest.uniprot.org/uniprotkb/search?query=${encodeURIComponent(query)}&format=json&size=1`;
    const data = await safeFetchJson<{
      results?: Array<{
        primaryAccession?: string;
        proteinDescription?: { recommendedName?: { fullName?: { value?: string } } };
        genes?: Array<{ geneName?: { value?: string } }>;
        comments?: Array<{ commentType?: string; texts?: Array<{ value?: string }> }>;
        sequence?: { length?: number };
      }>;
    }>(url);

    const entry = data.results?.[0];
    if (!entry?.primaryAccession) {
      return {
        item: null,
        status: { source: 'UniProt', status: 'empty', recordCount: 0, query: cleanSymbol, latencyMs: Date.now() - started, url: viewUrl },
      };
    }

    const fnComment = entry.comments?.find((c) => c.commentType === 'FUNCTION');
    const item: NonNullable<LiveDatabaseRecord['uniprotInfo']> = {
      accession: entry.primaryAccession,
      proteinName: entry.proteinDescription?.recommendedName?.fullName?.value ?? cleanSymbol,
      geneName: entry.genes?.[0]?.geneName?.value ?? cleanSymbol,
      functionSummary: (fnComment?.texts?.[0]?.value ?? '').slice(0, 420),
      length: Number(entry.sequence?.length ?? 0),
      url: `https://www.uniprot.org/uniprotkb/${encodeURIComponent(entry.primaryAccession)}/entry`,
    };
    setCached(cacheKey, item);
    return {
      item,
      status: {
        source: 'UniProt',
        status: 'ok',
        recordCount: 1,
        query: cleanSymbol,
        latencyMs: Date.now() - started,
        url: item.url,
      },
    };
  } catch {
    return {
      item: null,
      status: { source: 'UniProt', status: 'error', recordCount: 0, query: cleanSymbol, latencyMs: Date.now() - started, url: viewUrl },
    };
  }
}

export async function fetchOpenTargetsByEnsembl(ensemblId: string): Promise<{
  diseases: LiveDatabaseRecord['openTargetsDiseases'];
  drugs: LiveDatabaseRecord['openTargetsDrugs'];
  status: ExternalSourceStatus;
}> {
  const started = Date.now();
  const cleanId = ensemblId.trim().replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  const viewUrl = cleanId
    ? `https://platform.opentargets.org/target/${encodeURIComponent(cleanId)}`
    : 'https://platform.opentargets.org/';
  if (!cleanId.startsWith('ENSG')) {
    return {
      diseases: [],
      drugs: [],
      status: { source: 'OpenTargets', status: 'empty', recordCount: 0, query: cleanId, latencyMs: 0, url: viewUrl },
    };
  }

  const cacheKey = `ot:${cleanId}`;
  const cached = getCached<{
    diseases: LiveDatabaseRecord['openTargetsDiseases'];
    drugs: LiveDatabaseRecord['openTargetsDrugs'];
  }>(cacheKey);
  if (cached) {
    return {
      ...cached,
      status: {
        source: 'OpenTargets',
        status: cached.diseases.length + cached.drugs.length > 0 ? 'ok' : 'empty',
        recordCount: cached.diseases.length + cached.drugs.length,
        query: cleanId,
        latencyMs: Date.now() - started,
        url: viewUrl,
      },
    };
  }

  const graphqlQuery = `
    query TargetInsights($id: String!) {
      target(ensemblId: $id) {
        associatedDiseases(page: { index: 0, size: 6 }) {
          rows {
            score
            disease {
              id
              name
              therapeuticAreas { name }
            }
          }
        }
      }
    }
  `;

  try {
    const resp = await safeFetchJson<{
      data?: {
        target?: {
          associatedDiseases?: {
            rows?: Array<{
              score?: number;
              disease?: { id?: string; name?: string; therapeuticAreas?: Array<{ name?: string }> };
            }>;
          };
          knownDrugs?: {
            rows?: Array<{
              phase?: number;
              status?: string;
              mechanismOfAction?: string;
              drug?: { id?: string; name?: string; drugType?: string };
              disease?: { name?: string };
            }>;
          };
        };
      };
    }>('https://api.platform.opentargets.org/api/v4/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: graphqlQuery, variables: { id: cleanId } }),
    });

    const target = resp.data?.target;
    const diseases: LiveDatabaseRecord['openTargetsDiseases'] = (target?.associatedDiseases?.rows ?? [])
      .filter((r) => r.disease?.name)
      .map((r) => ({
        id: String(r.disease?.id ?? ''),
        name: String(r.disease?.name ?? ''),
        score: Number(((r.score ?? 0) * 100).toFixed(1)),
        therapeuticAreas: (r.disease?.therapeuticAreas ?? []).map((a) => String(a.name ?? '')).filter(Boolean).slice(0, 2),
        url: `https://platform.opentargets.org/disease/${encodeURIComponent(String(r.disease?.id ?? ''))}`,
      }));

    const seenDrug = new Set<string>();
    const drugs: LiveDatabaseRecord['openTargetsDrugs'] = [];
    for (const r of target?.knownDrugs?.rows ?? []) {
      const name = String(r.drug?.name ?? '').trim();
      const id = String(r.drug?.id ?? '').trim();
      if (!name || seenDrug.has(name.toLowerCase())) continue;
      seenDrug.add(name.toLowerCase());
      drugs.push({
        id,
        name,
        drugType: String(r.drug?.drugType ?? 'Small molecule'),
        phase: Number(r.phase ?? 0),
        status: String(r.status ?? ''),
        mechanism: String(r.mechanismOfAction ?? ''),
        diseaseName: String(r.disease?.name ?? ''),
        url: `https://platform.opentargets.org/drug/${encodeURIComponent(id)}`,
      });
    }

    setCached(cacheKey, { diseases, drugs });
    return {
      diseases,
      drugs,
      status: {
        source: 'OpenTargets',
        status: diseases.length + drugs.length > 0 ? 'ok' : 'empty',
        recordCount: diseases.length + drugs.length,
        query: cleanId,
        latencyMs: Date.now() - started,
        url: viewUrl,
      },
    };
  } catch {
    return {
      diseases: [],
      drugs: [],
      status: { source: 'OpenTargets', status: 'error', recordCount: 0, query: cleanId, latencyMs: Date.now() - started, url: viewUrl },
    };
  }
}

export async function fetchPubChemCompound(nameOrCid: string | number): Promise<LiveDatabaseRecord['pubchemCompounds'][number] | null> {
  const key = String(nameOrCid).trim().slice(0, 80);
  if (!key) return null;

  const cacheKey = `pubchem:${key.toLowerCase()}`;
  const cached = getCached<LiveDatabaseRecord['pubchemCompounds'][number] | null>(cacheKey);
  if (cached !== null) return cached;

  const isCid = /^\d{1,12}$/.test(key);
  const pathPart = isCid ? `cid/${encodeURIComponent(key)}` : `name/${encodeURIComponent(key)}`;
  const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/${pathPart}/property/Title,MolecularFormula,MolecularWeight,IUPACName,CanonicalSMILES/JSON`;

  try {
    const data = await safeFetchJson<{
      PropertyTable?: {
        Properties?: Array<{
          CID?: number;
          Title?: string;
          MolecularFormula?: string;
          MolecularWeight?: string | number;
          IUPACName?: string;
          CanonicalSMILES?: string;
          ConnectivitySMILES?: string;
        }>;
      };
    }>(url);

    const prop = data.PropertyTable?.Properties?.[0];
    if (!prop?.CID) {
      setCached(cacheKey, null);
      return null;
    }

    const result: LiveDatabaseRecord['pubchemCompounds'][number] = {
      name: String(prop.Title ?? key),
      cid: prop.CID,
      molecularFormula: String(prop.MolecularFormula ?? '—'),
      molecularWeight: prop.MolecularWeight ? `${Number(prop.MolecularWeight).toFixed(2)} g/mol` : '—',
      iupacName: String(prop.IUPACName ?? ''),
      smiles: String(prop.CanonicalSMILES ?? prop.ConnectivitySMILES ?? ''),
      url: `https://pubchem.ncbi.nlm.nih.gov/compound/${prop.CID}`,
      imageUrl: `/api/pubchem/image/${prop.CID}`,
    };
    setCached(cacheKey, result);
    return result;
  } catch {
    return null;
  }
}

export async function fetchPubChemBatch(drugNames: Array<string | ReferenceDrug>): Promise<{
  items: LiveDatabaseRecord['pubchemCompounds'];
  status: ExternalSourceStatus;
}> {
  const started = Date.now();
  const uniqueNames = Array.from(
    new Set(
      drugNames
        .map((d) => (typeof d === 'string' ? d.trim() : d.name.trim()))
        .filter(Boolean)
    )
  ).slice(0, 6);

  if (uniqueNames.length === 0) {
    return {
      items: [],
      status: {
        source: 'PubChem',
        status: 'empty',
        recordCount: 0,
        query: '',
        latencyMs: 0,
        url: 'https://pubchem.ncbi.nlm.nih.gov/',
      },
    };
  }

  const settled = await Promise.all(uniqueNames.map((n) => fetchPubChemCompound(n)));
  const items = settled.filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    items,
    status: {
      source: 'PubChem',
      status: items.length > 0 ? 'ok' : 'error',
      recordCount: items.length,
      query: uniqueNames.join(', '),
      latencyMs: Date.now() - started,
      url: `https://pubchem.ncbi.nlm.nih.gov/#query=${encodeURIComponent(uniqueNames[0])}`,
    },
  };
}

export async function fetchAllLiveSources(params: {
  geneSymbol: string;
  ensemblId?: string;
  clinvarQuery?: string;
  seedDrugs: ReferenceDrug[];
}): Promise<LiveDatabaseRecord> {
  const geneQ = params.geneSymbol || params.clinvarQuery || '';
  const clinvarQ = params.clinvarQuery || params.geneSymbol || '';

  // Serialize NCBI Gene and ClinVar briefly to respect NCBI's 3 req/sec public limit
  const [ensembl, uniprot, ncbi] = await Promise.all([
    fetchEnsemblGene(geneQ),
    fetchUniprotProtein(geneQ),
    fetchNcbiGenes(geneQ),
  ]);
  await new Promise((resolve) => setTimeout(resolve, 420));
  const clinvar = await fetchClinVarVariants(clinvarQ);

  const resolvedEnsemblId = params.ensemblId || ensembl.item?.id || '';
  const openTargets = await fetchOpenTargetsByEnsembl(resolvedEnsemblId);

  // Build drug lookup list prioritizing curated reference drugs + top OpenTargets drugs
  const candidateDrugNames: string[] = [];
  for (const d of params.seedDrugs) {
    candidateDrugNames.push(d.name);
  }
  for (const d of openTargets.drugs) {
    if (d.drugType.toLowerCase().includes('small') && !candidateDrugNames.some((n) => n.toLowerCase() === d.name.toLowerCase())) {
      candidateDrugNames.push(d.name);
    }
  }
  const pubchem = await fetchPubChemBatch(candidateDrugNames.slice(0, 6));

  return {
    ncbiGenes: ncbi.items,
    clinvarVariants: clinvar.items,
    ensemblInfo: ensembl.item,
    uniprotInfo: uniprot.item,
    openTargetsDiseases: openTargets.diseases,
    openTargetsDrugs: openTargets.drugs,
    pubchemCompounds: pubchem.items,
    sourceStatuses: [
      ncbi.status,
      clinvar.status,
      ensembl.status,
      uniprot.status,
      openTargets.status,
      pubchem.status,
    ],
  };
}
