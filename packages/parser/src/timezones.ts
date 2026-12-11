/**
 * Station → IANA time zone, for Alaska Airlines destinations.
 *
 * Crew Access prints local times, and the parser's absolute minutes treat
 * them as one clock — so a SEA→HNL leg reads 4:35 instead of its true
 * 6:35, and duty (report to release) undercounts by the time-zone gap
 * on every Hawaii / Mexico / East Coast trip. The fix: duty is
 * corrected by (offset at the report station − offset at the release
 * station), with deadhead legs corrected the same way. Only the duty
 * endpoints matter — ground time between legs is at one station, and
 * the over-duty premium already accumulates printed block time, so it
 * needs no correction. Trip Details duty is printed by the airline and
 * is already true elapsed, so this applies to Crew Access only.
 *
 * Offsets come from Intl (full DST rules for the date in question), so
 * no hand-rolled DST table. An unknown station returns null and the
 * caller falls back to the uncorrected value — never a partial
 * correction. The offset is read at the wall time treated as a UTC
 * instant, which is exact except within about an hour of a DST
 * transition (flights report mid-day, so this does not bite).
 */

const STATION_TIMEZONES: Record<string, string> = {
  // US Pacific
  SEA: 'America/Los_Angeles', PDX: 'America/Los_Angeles', GEG: 'America/Los_Angeles',
  PSC: 'America/Los_Angeles', BLI: 'America/Los_Angeles', PAE: 'America/Los_Angeles',
  RNO: 'America/Los_Angeles', SMF: 'America/Los_Angeles', SFO: 'America/Los_Angeles',
  SJC: 'America/Los_Angeles', OAK: 'America/Los_Angeles', SAN: 'America/Los_Angeles',
  LAX: 'America/Los_Angeles', PSP: 'America/Los_Angeles', FAT: 'America/Los_Angeles',
  SBA: 'America/Los_Angeles', SNA: 'America/Los_Angeles', ONT: 'America/Los_Angeles',
  BUR: 'America/Los_Angeles', LGB: 'America/Los_Angeles', MRY: 'America/Los_Angeles',
  STS: 'America/Los_Angeles', RDD: 'America/Los_Angeles', ACV: 'America/Los_Angeles',
  CEC: 'America/Los_Angeles', EUG: 'America/Los_Angeles', MFR: 'America/Los_Angeles',
  RDM: 'America/Los_Angeles', LAS: 'America/Los_Angeles', YKM: 'America/Los_Angeles',
  ALW: 'America/Los_Angeles', PUW: 'America/Los_Angeles', LWS: 'America/Los_Angeles',
  // US Mountain (Denver time)
  DEN: 'America/Denver', SLC: 'America/Denver', COS: 'America/Denver',
  GJT: 'America/Denver', DRO: 'America/Denver', ASE: 'America/Denver',
  EGE: 'America/Denver', HDN: 'America/Denver', MTJ: 'America/Denver',
  BZN: 'America/Denver', JAC: 'America/Denver', MSO: 'America/Denver',
  FCA: 'America/Denver', GTF: 'America/Denver', HLN: 'America/Denver',
  BIL: 'America/Denver', CPR: 'America/Denver', RKS: 'America/Denver',
  VEL: 'America/Denver', CDC: 'America/Denver', SGU: 'America/Denver',
  PGA: 'America/Denver', ABQ: 'America/Denver', SAF: 'America/Denver',
  ROW: 'America/Denver', BOI: 'America/Boise', SUN: 'America/Boise',
  IDA: 'America/Boise', TWF: 'America/Boise',
  // Arizona (no DST)
  PHX: 'America/Phoenix', TUS: 'America/Phoenix', FLG: 'America/Phoenix',
  YUM: 'America/Phoenix', GCN: 'America/Phoenix',
  // US Central
  DFW: 'America/Chicago', DAL: 'America/Chicago', AUS: 'America/Chicago',
  HOU: 'America/Chicago', IAH: 'America/Chicago', SAT: 'America/Chicago',
  CRP: 'America/Chicago', MFE: 'America/Chicago', BRO: 'America/Chicago',
  LRD: 'America/Chicago', OKC: 'America/Chicago', TUL: 'America/Chicago',
  MCI: 'America/Chicago', STL: 'America/Chicago', MSP: 'America/Chicago',
  ORD: 'America/Chicago', MDW: 'America/Chicago', MKE: 'America/Chicago',
  MSN: 'America/Chicago', GRB: 'America/Chicago', CID: 'America/Chicago',
  DSM: 'America/Chicago', OMA: 'America/Chicago', LNK: 'America/Chicago',
  ICT: 'America/Chicago', LIT: 'America/Chicago', XNA: 'America/Chicago',
  FSM: 'America/Chicago', BNA: 'America/Chicago', MEM: 'America/Chicago',
  CHA: 'America/Chicago', TYS: 'America/Chicago', HSV: 'America/Chicago',
  BHM: 'America/Chicago', MGM: 'America/Chicago', MOB: 'America/Chicago',
  JAN: 'America/Chicago', GPT: 'America/Chicago', MSY: 'America/Chicago',
  SHV: 'America/Chicago', BMI: 'America/Chicago', PIA: 'America/Chicago',
  SPI: 'America/Chicago', RST: 'America/Chicago', FAR: 'America/Chicago',
  GFK: 'America/Chicago', BIS: 'America/Chicago', MOT: 'America/Chicago',
  FSD: 'America/Chicago', ABR: 'America/Chicago', RAP: 'America/Chicago',
  DLH: 'America/Chicago', ATW: 'America/Chicago',
  // US Eastern
  EWR: 'America/New_York', JFK: 'America/New_York', LGA: 'America/New_York',
  BOS: 'America/New_York', DCA: 'America/New_York', IAD: 'America/New_York',
  BWI: 'America/New_York', PHL: 'America/New_York', PIT: 'America/New_York',
  CLT: 'America/New_York', RDU: 'America/New_York', GSO: 'America/New_York',
  AVL: 'America/New_York', CAE: 'America/New_York', GSP: 'America/New_York',
  CHS: 'America/New_York', MYR: 'America/New_York', SAV: 'America/New_York',
  JAX: 'America/New_York', MCO: 'America/New_York', TPA: 'America/New_York',
  FLL: 'America/New_York', MIA: 'America/New_York', PBI: 'America/New_York',
  RSW: 'America/New_York', SRQ: 'America/New_York', DAB: 'America/New_York',
  ATL: 'America/New_York', ROC: 'America/New_York', BUF: 'America/New_York',
  SYR: 'America/New_York', ALB: 'America/New_York', BDL: 'America/New_York',
  PVD: 'America/New_York', MHT: 'America/New_York', PWM: 'America/New_York',
  BGR: 'America/New_York', BTV: 'America/New_York', ACK: 'America/New_York',
  MVY: 'America/New_York', HYA: 'America/New_York', ORH: 'America/New_York',
  ISP: 'America/New_York', SWF: 'America/New_York', HPN: 'America/New_York',
  TTN: 'America/New_York', ACY: 'America/New_York', MDT: 'America/New_York',
  ABE: 'America/New_York', AVP: 'America/New_York', CRW: 'America/New_York',
  HTS: 'America/New_York', LEX: 'America/New_York', SDF: 'America/New_York',
  CVG: 'America/New_York', DAY: 'America/New_York', CMH: 'America/New_York',
  CLE: 'America/New_York', CAK: 'America/New_York', TOL: 'America/New_York',
  IND: 'America/New_York', FWA: 'America/New_York', SBN: 'America/New_York',
  GRR: 'America/New_York', LAN: 'America/New_York', FNT: 'America/New_York',
  TVC: 'America/New_York', PLN: 'America/New_York', MBS: 'America/New_York',
  AZO: 'America/New_York',
  // Alaska (Anchorage time covers most of the state; Nome for the
  // Bering Strait stations, Adak for the Aleutians)
  ANC: 'America/Anchorage', FAI: 'America/Anchorage', JNU: 'America/Anchorage',
  KTN: 'America/Anchorage', SIT: 'America/Anchorage', YAK: 'America/Anchorage',
  CDV: 'America/Anchorage', HOM: 'America/Anchorage', ENA: 'America/Anchorage',
  ILI: 'America/Anchorage', SVA: 'America/Anchorage', ANI: 'America/Anchorage',
  BET: 'America/Anchorage', BRW: 'America/Anchorage', SCC: 'America/Anchorage',
  AKN: 'America/Anchorage', DUT: 'America/Anchorage', GST: 'America/Anchorage',
  HNS: 'America/Anchorage', PSG: 'America/Anchorage', WRG: 'America/Anchorage',
  OME: 'America/Nome', OTZ: 'America/Nome', ADK: 'America/Adak',
  // Hawaii (no DST)
  HNL: 'Pacific/Honolulu', OGG: 'Pacific/Honolulu', KOA: 'Pacific/Honolulu',
  LIH: 'Pacific/Honolulu', ITO: 'Pacific/Honolulu', JHM: 'Pacific/Honolulu',
  MKK: 'Pacific/Honolulu', LNY: 'Pacific/Honolulu',
  // Canada
  YVR: 'America/Vancouver', YYJ: 'America/Vancouver', YLW: 'America/Vancouver',
  YXS: 'America/Vancouver', YQQ: 'America/Vancouver', YXT: 'America/Vancouver',
  YPR: 'America/Vancouver', YYC: 'America/Edmonton', YEG: 'America/Edmonton',
  YMM: 'America/Edmonton', YXE: 'America/Edmonton', YQR: 'America/Regina',
  YWG: 'America/Winnipeg', YYZ: 'America/Toronto', YOW: 'America/Toronto',
  YUL: 'America/Toronto', YQB: 'America/Toronto', YHZ: 'America/Halifax',
  YSJ: 'America/Halifax', YQM: 'America/Halifax', YFC: 'America/Halifax',
  YYT: 'America/St_Johns', YZF: 'America/Yellowknife', YXY: 'America/Whitehorse',
  // Mexico (no DST since 2022)
  PVR: 'America/Mazatlan', SJD: 'America/Mazatlan', MZT: 'America/Mazatlan',
  LTO: 'America/Mazatlan', MEX: 'America/Mexico_City', GDL: 'America/Mexico_City',
  MTY: 'America/Monterrey', ZIH: 'America/Mexico_City', ACA: 'America/Mexico_City',
  OAX: 'America/Mexico_City', HUX: 'America/Mexico_City', TGZ: 'America/Mexico_City',
  VSA: 'America/Mexico_City', MID: 'America/Mexico_City', CUU: 'America/Chihuahua',
  HMO: 'America/Hermosillo', TRC: 'America/Monterrey', ZLO: 'America/Mexico_City',
  CUN: 'America/Cancun', CZM: 'America/Cancun',
  // Central America & Caribbean
  BZE: 'America/Belize', SJO: 'America/Costa_Rica', LIR: 'America/Costa_Rica',
  GUA: 'America/Guatemala', SAL: 'America/El_Salvador', MGA: 'America/Managua',
  PTY: 'America/Panama', PUJ: 'America/Santo_Domingo', SDQ: 'America/Santo_Domingo',
  STI: 'America/Santo_Domingo', POP: 'America/Santo_Domingo', LRM: 'America/Santo_Domingo',
  MBJ: 'America/Jamaica', KIN: 'America/Jamaica', NAS: 'America/Nassau',
  GCM: 'America/Cayman', CUR: 'America/Curacao', BGI: 'America/Barbados',
  POS: 'America/Port_of_Spain', GEO: 'America/Guyana', SXM: 'America/St_Martin',
  ANU: 'America/Antigua',
  // Europe
  LHR: 'Europe/London', LGW: 'Europe/London', MAN: 'Europe/London',
  EDI: 'Europe/London', GLA: 'Europe/London', BHX: 'Europe/London',
  DUB: 'Europe/Dublin', SNN: 'Europe/Dublin', ORK: 'Europe/Dublin',
  KEF: 'Atlantic/Reykjavik', CDG: 'Europe/Paris', ORY: 'Europe/Paris',
  NCE: 'Europe/Paris', MRS: 'Europe/Paris', TLS: 'Europe/Paris',
  BOD: 'Europe/Paris', LYS: 'Europe/Paris', FRA: 'Europe/Berlin',
  MUC: 'Europe/Berlin', DUS: 'Europe/Berlin', HAM: 'Europe/Berlin',
  STR: 'Europe/Berlin', CGN: 'Europe/Berlin', LEJ: 'Europe/Berlin',
  AMS: 'Europe/Amsterdam', MAD: 'Europe/Madrid', BCN: 'Europe/Madrid',
  PMI: 'Europe/Madrid', AGP: 'Europe/Madrid', ALC: 'Europe/Madrid',
  IBZ: 'Europe/Madrid', TFS: 'Atlantic/Canary', LPA: 'Atlantic/Canary',
  FCO: 'Europe/Rome', CIA: 'Europe/Rome', MXP: 'Europe/Rome',
  LIN: 'Europe/Rome', VCE: 'Europe/Rome', NAP: 'Europe/Rome',
  CTA: 'Europe/Rome', PMO: 'Europe/Rome', ZRH: 'Europe/Zurich',
  GVA: 'Europe/Zurich', BSL: 'Europe/Zurich', LIS: 'Europe/Lisbon',
  OPO: 'Europe/Lisbon', FAO: 'Europe/Lisbon', VIE: 'Europe/Vienna',
  BRU: 'Europe/Brussels', CPH: 'Europe/Copenhagen', ARN: 'Europe/Stockholm',
  OSL: 'Europe/Oslo', HEL: 'Europe/Helsinki',
  // Asia-Pacific
  NRT: 'Asia/Tokyo', HND: 'Asia/Tokyo', KIX: 'Asia/Tokyo', NGO: 'Asia/Tokyo',
  CTS: 'Asia/Tokyo', FUK: 'Asia/Tokyo', OKA: 'Asia/Tokyo', ICN: 'Asia/Seoul',
  PUS: 'Asia/Seoul', CJU: 'Asia/Seoul', PEK: 'Asia/Shanghai', PVG: 'Asia/Shanghai',
  CAN: 'Asia/Shanghai', SZX: 'Asia/Shanghai', XIY: 'Asia/Shanghai',
  CTU: 'Asia/Shanghai', KMG: 'Asia/Shanghai', HKG: 'Asia/Hong_Kong',
  TPE: 'Asia/Taipei', KHH: 'Asia/Taipei', SYD: 'Australia/Sydney',
  CBR: 'Australia/Sydney', NTL: 'Australia/Sydney', MEL: 'Australia/Melbourne',
  AVV: 'Australia/Melbourne', BNE: 'Australia/Brisbane', OOL: 'Australia/Brisbane',
  CNS: 'Australia/Brisbane', TSV: 'Australia/Brisbane', ASP: 'Australia/Darwin',
  DRW: 'Australia/Darwin', PER: 'Australia/Perth', ADL: 'Australia/Adelaide',
  AKL: 'Pacific/Auckland', WLG: 'Pacific/Auckland', CHC: 'Pacific/Auckland',
  ZQN: 'Pacific/Auckland', PMR: 'Pacific/Auckland', NSN: 'Pacific/Auckland',
  DUD: 'Pacific/Auckland', PPT: 'Pacific/Tahiti', NAN: 'Pacific/Fiji',
};

/** IANA zone for a station code, or undefined when unknown. */
export function stationTimeZone(station: string): string | undefined {
  return STATION_TIMEZONES[station];
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function offsetFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'longOffset',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(tz, fmt);
  }
  return fmt;
}

/**
 * UTC offset in minutes (e.g. PST −480, HST −600) for `station` at the
 * wall time `absMinutes` (minutes since the Unix epoch, as produced by
 * absoluteMinutes — i.e. the printed local time read as UTC). Returns
 * null for an unknown station. The offset is read at the instant the
 * wall time names, which is exact except within about an hour of a DST
 * transition.
 */
export function utcOffsetMinutes(station: string, absMinutes: number | null): number | null {
  if (absMinutes === null) return null;
  const tz = STATION_TIMEZONES[station];
  if (!tz) return null;
  const parts = offsetFormatter(tz).formatToParts(new Date(absMinutes * 60_000));
  const offsetPart = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
  const m = offsetPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}
