// Category of each reference video, taken from the 6 analysis reports
// (Clipo_Relatorios_53_Videos.md: section headings of D1–D5 and the lote 5/6 tables).
// Origin of every label: "relatorio" (human/AI visual inspection), not measured.

export const CATEGORIAS = {
  curiosidade: ["4l9SNRVvHbk", "3JuVMaxNKdE", "89FbCskKg6c", "b926Ep7u6KQ", "D0mHGQghCbc", "l70tcuInTz0", "OGAE2tLRuuk", "ozZFCplCPdg", "pD2rC0jMvtE", "uJnpj5lYffg", "zabmPGDEktM", "WUBO_fx0FWM"],
  edutainment: ["0pEJhXA99xg", "4FUqZRhoRuI", "lljd5Pk3vV4", "taAalwWojXw"],
  podcast: ["6cpSx2YBboI", "9VNJB5DdNRk", "npN4F1IyrhA", "QJRO573nHCQ", "VDXpzb7i3Gk", "xgiy6ug8JjQ", "WaIHaQt3_9A"],
  talkshow: ["gPCPTC2RgnM", "PPRzOShok7I", "pWrEFSXi2Zw", "so4YSA_qKQM", "TJusIDDiHJ8", "VgNATvNoLDI", "vjGg7OOErHA"],
  react: ["_ejxFReZPTU", "8hpAtxjLP_k", "DNxGBX3OUG8", "FPAp3PVkFUs", "PlnqHAbMr80", "SZx4-nR6cL0", "WqfRpXBw-Dc", "y16gr-aGPOE"],
  gaming: ["8VFR6Z3DPeU", "FxWktPJoiOQ", "pzz6CmQyf3E"],
  autoridade: ["DDRP89Lizrg", "ifO4q27kNBA", "oAmz1nHpME0", "R42wP2HwPpI"],
  motion: ["8i3WzfJgih0", "J0JtNgxh6u4", "lirInMjpqYI", "nRno2CmIayE", "nUm71bqlAmc", "P9zUSpLDX6Q", "pcKlqFQPG-o", "x42USYbEcn8"],
};

export const categoriaDe = (id) => Object.entries(CATEGORIAS).find(([, ids]) => ids.includes(id))?.[0] ?? null;
