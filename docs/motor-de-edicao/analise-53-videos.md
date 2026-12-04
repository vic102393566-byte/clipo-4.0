# Análise técnica dos 53 vídeos de referência

> Arquivo gerado por `node tools/referencias/agregar.mjs` (2026-12-04). Não edite à mão.

Medições técnicas de Shorts já editados por terceiros. Não há dados de retenção/desempenho: nada aqui indica o que performa melhor, só como esses vídeos são editados.

- **Calibração:** 43 vídeos. **Validação (separados, não usados aqui):** 0pEJhXA99xg, 4l9SNRVvHbk, FPAp3PVkFUs, FxWktPJoiOQ, SZx4-nR6cL0, WaIHaQt3_9A, gPCPTC2RgnM, l70tcuInTz0, oAmz1nHpME0, x42USYbEcn8.
- Formato das células: mediana (p25–p75) dos vídeos de calibração da categoria.
- Fala: 53 de 53 vídeos transcritos. Frações de fala/gancho contam só vídeos com locução.
- **Origem:**
  - **medido**: lido pelo FFmpeg/FFprobe (dados do arquivo, loudness EBU R128, silêncio absoluto, cortes `scdet`);
  - **estimado**: heurística do script em quadros reduzidos, aproximado (veja `docs/motor-de-edicao/metodo-analise.md`);
  - **inferido**: regra aplicada à transcrição (mecanismo de gancho, promessa retomada, CTA, loop) em PT/EN/ES;
  - **relatório**: a categoria de cada vídeo vem dos relatórios visuais e não foi medida.
- As categorias têm poucos vídeos (gaming, edutainment e autoridade têm 2–3). Nelas, a mediana é indicação, não regra.

## Ritmo, cortes e pausas
| Métrica | Origem | Geral (n=43) | autoridade (n=3) | curiosidade (n=10) | edutainment (n=3) | gaming (n=2) | motion (n=7) | podcast (n=6) | react (n=6) | talkshow (n=6) |
|---|---|---|---|---|---|---|---|---|---|---|
| duracao_s | medido | 51.87 (40.47–66.24) | 53.78 (49.51–55.2) | 51.46 (39.03–58.3) | 152.53 (98.82–165.13) | 128.12 (108.33–147.9) | 48.65 (42.12–62.6) | 95.17 (65.4–113.31) | 23.44 (17.06–37.28) | 46.47 (40.19–49.29) |
| cortes_por_min | medido | 21.2 (12.53–32.23) | 5.31 (2.66–13.26) | 32.23 (25.07–44.18) | 11.82 (11.42–17.22) | 16.79 (15.01–18.56) | 10.89 (1.41–14.97) | 23.68 (17.22–29.28) | 13.54 (2.98–26.55) | 31.66 (21.51–35.71) |
| plano_mediano_s | medido | 2.08 (1.52–3.29) | 6.37 (4.14–31.49) | 1.68 (1.3–2.05) | 3.27 (2.73–3.84) | 2.78 (2.62–2.93) | 4.17 (1.93–22.14) | 1.81 (1.64–2.13) | 3.61 (1.7–13.06) | 1.58 (1.5–1.93) |
| maior_plano_s | medido | 8.81 (5.09–17.29) | 17.67 (12.75–37.14) | 5.31 (4.1–7.15) | 27.43 (16.7–30.58) | 15.59 (13.12–18.05) | 29.03 (14.2–32.98) | 9.85 (6.04–12.11) | 9.12 (6.18–14.48) | 5.47 (4.01–7.67) |
| primeiro_corte_s | medido | 2.83 (1.58–3.67) | 9.23 (6.3–12.15) | 2.98 (2.97–2.98) | 2.57 (2.25–5.67) | 0.03 | 4.17 (3.28–32.87) | 1.57 (1.31–2.45) | 0.67 (0.53–7.7) | 1.9 (1.34–2.61) |
| pausas_por_min | estimado | 18.51 (10.03–29.31) | 17.25 (8.63–23.69) | 9.61 (5.25–12.11) | 32.75 (17.7–34.86) | 24.26 (19.1–29.41) | 19.6 (16.96–26.84) | 16.9 (12.55–22.84) | 23.71 (12.21–28.09) | 33.48 (25.79–38.06) |
| pausa_mediana_s | estimado | 0.21 (0.18–0.26) | 0.19 (0.18–0.21) | 0.18 (0.16–0.2) | 0.26 (0.21–0.27) | 0.21 (0.21–0.22) | 0.24 (0.22–0.25) | 0.18 (0.18–0.2) | 0.27 (0.23–0.3) | 0.29 (0.27–0.3) |
| pausa_p90_s | estimado | 0.34 (0.24–0.44) | 0.29 (0.26–0.31) | 0.23 (0.2–0.26) | 0.38 (0.27–0.38) | 0.5 (0.46–0.54) | 0.4 (0.37–0.43) | 0.24 (0.22–0.28) | 0.45 (0.4–0.52) | 0.7 (0.52–0.77) |
| maior_pausa_s | estimado | 0.46 (0.26–0.59) | 0.26 (0.13–0.32) | 0.25 (0.21–0.28) | 0.46 (0.31–0.46) | 0.74 (0.63–0.85) | 0.5 (0.47–0.55) | 0.34 (0.25–0.46) | 0.49 (0.46–0.6) | 1.03 (0.81–1.24) |
| fracao_em_pausa | estimado | 0.07 (0.04–0.14) | 0.05 (0.03–0.09) | 0.03 (0.01–0.04) | 0.15 (0.08–0.16) | 0.12 (0.09–0.15) | 0.09 (0.07–0.12) | 0.06 (0.04–0.08) | 0.11 (0.06–0.16) | 0.2 (0.17–0.23) |
| cortes_em_pausa | estimado | 0.24 (0.06–0.5) | 0.34 (0.17–0.51) | 0.06 (0.05–0.07) | 0.71 (0.36–0.76) | 0.36 (0.29–0.43) | 0.5 (0.3–0.92) | 0.24 (0.18–0.26) | 0 (0–0.35) | 0.46 (0.35–0.54) |

## Zoom, cena e efeitos
| Métrica | Origem | Geral (n=43) | autoridade (n=3) | curiosidade (n=10) | edutainment (n=3) | gaming (n=2) | motion (n=7) | podcast (n=6) | react (n=6) | talkshow (n=6) |
|---|---|---|---|---|---|---|---|---|---|---|
| trocas_de_cena_por_min | estimado | 5.74 (2.13–13.02) | 0 (0–3.91) | 14.57 (9.03–20.67) | 5.32 (4.18–5.81) | 7.73 (5.84–9.63) | 5.14 (1.37–9.36) | 2.14 (1.69–3.75) | 2.19 (0–5.4) | 12.83 (5.47–19.63) |
| jump_cuts_por_min | estimado | 9.24 (4.73–15.63) | 5.31 (2.66–8.79) | 12.93 (9.9–20.11) | 8.78 (6.75–11.71) | 5.59 (5.17–6.02) | 0.65 (0–3) | 14.04 (9.61–16.77) | 10.68 (1.55–23.26) | 12.18 (9.98–13.57) |
| punch_ins_por_min | estimado | 0 (0–1.74) | 0 | 0 (0–1.21) | 0 | 1.72 (1.22–2.21) | 0 | 3.01 (2.25–3.17) | 0 | 1.53 (1.25–1.76) |
| escala_punch | estimado | 1.37 (1.26–1.53) | — | 1.66 (1.57–1.66) | — | 1.34 (1.31–1.36) | — | 1.23 (1.2–1.33) | 1.33 | 1.5 (1.46–1.5) |
| planos_com_zoom_continuo | estimado | 0.36 (0.17–0.53) | 0.5 (0.35–0.75) | 0.34 (0.2–0.45) | 0.14 (0.13–0.25) | 0.44 (0.42–0.46) | 0.55 (0.47–0.93) | 0.54 (0.46–0.56) | 0.06 (0–0.22) | 0.19 (0.13–0.23) |
| planos_com_pan | estimado | 0.1 (0.04–0.24) | 0 (0–0.08) | 0.23 (0.05–0.33) | 0.06 (0.03–0.14) | 0.18 (0.14–0.22) | 0.29 (0.16–0.5) | 0.1 (0.08–0.13) | 0 | 0.13 (0.06–0.2) |
| flashes_por_min | estimado | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| eventos_sonoros_por_min | estimado | 10.58 (5.66–22.25) | 11.94 (9.68–12.11) | 6.19 (5.19–9.99) | 15.53 (11.09–18.38) | 17.95 (12.02–23.89) | 13.06 (10.16–16.32) | 3.6 (1.93–4.78) | 20.77 (14.21–27.95) | 29.5 (25.02–44.18) |

## Áudio
| Métrica | Origem | Geral (n=43) | autoridade (n=3) | curiosidade (n=10) | edutainment (n=3) | gaming (n=2) | motion (n=7) | podcast (n=6) | react (n=6) | talkshow (n=6) |
|---|---|---|---|---|---|---|---|---|---|---|
| lufs_integrado | medido | -15.9 (-17.85–-14) | -20.8 (-22.05–-16.3) | -17.2 (-18.03–-16.3) | -18.1 (-20–-17.5) | -18.05 (-18.37–-17.72) | -14.1 (-16.65–-13.95) | -14 (-14–-10.48) | -14 (-15.42–-11.3) | -14 (-18.8–-14) |
| lra_lu | medido | 3.5 (2.7–4.8) | 4.2 (4.05–5.8) | 3.15 (2.95–3.4) | 4.4 (3.55–4.45) | 11.4 (10–12.8) | 2.3 (1.75–4.45) | 2.65 (2.45–2.85) | 5.35 (4.13–7.63) | 4.45 (4.33–6.38) |
| pico_real_dbtp | medido | -0.5 (-3.4–0.15) | -4.5 (-5.75–-1.9) | -0.3 (-0.5–-0.1) | 0 (-2.1–0) | -1.5 (-1.65–-1.35) | 0.2 (-0.4–0.5) | -3.7 (-4.3–-0.77) | 0.3 (-3.32–0.4) | -2.95 (-4.45–-1.75) |
| abertura_vs_media_lu | medido | -0.55 (-1.51–0.37) | -0.58 (-0.87–-0.34) | -0.81 (-2.14–1.18) | -0.55 (-0.84–0.31) | 1.11 (-1–3.23) | 0.26 (-1.11–0.76) | 0.08 (-0.22–0.29) | -0.66 (-2.25–-0.02) | -1.73 (-2.8–-0.16) |
| silencio_profundo_s | medido | 0 | 0 | 0 | 0 | 0.18 (0.09–0.26) | 0 | 0 | 0 (0–0.29) | 0.18 (0–0.64) |

## Legendas
| Métrica | Origem | Geral (n=43) | autoridade (n=3) | curiosidade (n=10) | edutainment (n=3) | gaming (n=2) | motion (n=7) | podcast (n=6) | react (n=6) | talkshow (n=6) |
|---|---|---|---|---|---|---|---|---|---|---|
| legenda_y | estimado | 0.65 (0.5–0.7) | 0.57 (0.54–0.61) | 0.7 (0.65–0.7) | 0.5 | — | 0.5 (0.5–0.53) | 0.6 (0.53–0.64) | 0.42 (0.29–0.56) | 0.8 |
| legenda_presenca | estimado | 0.89 (0.64–0.95) | 0.66 (0.63–0.68) | 0.95 (0.9–0.99) | 0.64 | — | 0.43 (0.43–0.6) | 0.92 (0.91–0.94) | 0.78 (0.7–0.87) | 0.56 (0.52–0.66) |
| legenda_trocas_por_s | estimado | 0.59 (0.44–0.68) | 0.57 (0.52–0.63) | 0.6 (0.51–0.68) | 0.44 | — | 0.37 (0.32–0.54) | 0.68 (0.61–0.68) | 0.32 (0.31–0.34) | 0.49 (0.34–0.51) |
| legenda_bloco_s | estimado | 1 (0.67–1) | 0.67 (0.5–0.83) | 1.33 (1.08–1.33) | 1 | — | 0.67 | 1 | 0.58 (0.54–0.63) | 0.67 |
| legenda_largura | estimado | 0.59 (0.55–0.65) | 0.61 (0.6–0.61) | 0.64 (0.6–0.68) | 0.81 | — | 0.55 (0.52–0.6) | 0.56 (0.55–0.58) | 0.68 (0.65–0.7) | 0.59 (0.43–0.6) |

## Fala (Whisper small local; transcrições guardadas só no computador)
| Métrica | Origem | Geral (n=43) | autoridade (n=3) | curiosidade (n=10) | edutainment (n=3) | gaming (n=2) | motion (n=7) | podcast (n=6) | react (n=6) | talkshow (n=6) |
|---|---|---|---|---|---|---|---|---|---|---|
| palavras_por_min | estimado | 192.98 (166.85–213.39) | 216.44 (214.74–266.75) | 186.3 (179.25–193.08) | 177.8 (172.79–192.63) | 156.46 (146.68–166.25) | 209.07 (200.33–228.72) | 217.81 (204.05–226.18) | 97.07 (86.62–135.93) | 153.16 (124.05–214.11) |
| cobertura_de_fala | estimado | 0.88 (0.69–0.9) | 0.86 (0.85–0.88) | 0.9 (0.89–0.91) | 0.91 (0.85–0.93) | 0.62 (0.6–0.65) | 0.89 (0.87–0.91) | 0.88 (0.86–0.89) | 0.59 (0.52–0.68) | 0.63 (0.57–0.72) |
| primeira_palavra_s | estimado | 0.22 (0.19–0.3) | 0.24 (0.22–0.27) | 0.22 (0.22–0.28) | 0.22 (0.2–0.27) | 0.22 (0.21–0.23) | 0.34 (0.25–0.46) | 0.17 (0.14–0.2) | 0.58 (0.24–0.68) | 0.18 (0.18–0.24) |
| palavras_por_frase | estimado | 15.49 (10.15–23.69) | 13.86 (13.21–13.96) | 17.78 (15.44–24.81) | 19.88 (19.69–21.84) | 21.86 (15.95–27.76) | 14.67 (11.19–20.19) | 28.86 (18.56–36.4) | 10.5 (5.47–30) | 5.26 (4.32–6.59) |
| perguntas_por_min | inferido | 0.97 (0–3.06) | 2.65 (1.89–2.92) | 0 (0–1.1) | 1.01 (0.9–1.17) | 3.37 (2.36–4.37) | 0 | 1.37 (0.59–2.51) | 0 (0–3.8) | 11.89 (7.5–18.27) |
| fala_termina_antes_do_fim_s | estimado | 0.11 (0.03–0.38) | -0.03 (-0.81–0.05) | 0.06 (0.04–0.1) | 2.13 (1.11–4.46) | 0.45 (0.34–0.57) | 0.11 (0.05–0.25) | -0.07 (-1.22–0.11) | 3.27 (0.5–7.55) | 0.12 (0.07–1.05) |
| legenda_palavras_por_bloco | inferido | 5.58 (4.82–6.69) | 8.36 (6.8–9.93) | 5.2 (4.54–5.8) | 7.86 | — | 9.33 (6.91–12.09) | 5.51 (5.08–5.92) | 4.78 (4.7–4.86) | 5.74 (5.7–5.86) |

## Ganchos e narrativa
| Métrica | Origem | Geral (n=43) | autoridade (n=3) | curiosidade (n=10) | edutainment (n=3) | gaming (n=2) | motion (n=7) | podcast (n=6) | react (n=6) | talkshow (n=6) |
|---|---|---|---|---|---|---|---|---|---|---|
| gancho_palavras_ate_3s | estimado | 9 (5–11) | 13 (12.5–16) | 5 (2–6.75) | 8 (8–8.5) | 12.5 (9.75–15.25) | 11 (9–11) | 10 (9.25–11.5) | 5 (3–10) | 11.5 (4.75–13.75) |
| gancho_primeira_frase_s | estimado | 3.84 (1.78–8.45) | 2.84 (2.27–5.38) | 2.35 (1.79–12.35) | 6.4 (4.11–7.01) | 4.34 (2.61–6.07) | 3.92 (2.99–6.5) | 39.79 (16.26–45.71) | 3.8 (1.32–3.86) | 1.19 (1.17–1.67) |
| promessa_retomada_no_fim | inferido | 0.07 (0–0.13) | 0.11 (0.09–0.13) | 0.03 (0–0.15) | 0.03 (0.02–0.07) | 0.04 (0.02–0.05) | 0.13 (0.04–0.24) | 0.09 (0.06–0.14) | 0 | 0.04 (0–0.08) |

| Característica (fração dos vídeos) | Geral | autoridade | curiosidade | edutainment | gaming | motion | podcast | react | talkshow |
|---|---|---|---|---|---|---|---|---|---|
| tem_locucao | 0.98 | 1 | 1 | 1 | 1 | 1 | 1 | 0.83 | 1 |
| fala_comeca_em_0_5s | 0.86 | 1 | 1 | 1 | 1 | 0.71 | 1 | 0.4 | 0.83 |
| gancho_sem_mecanismo_detectado | 0.17 | 0 | 0.2 | 0 | 0 | 0.14 | 0.17 | 0.6 | 0 |
| gancho_com_saudacao_ou_enrolacao | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| rotulo_de_serie_repetido | 0.19 | 0 | 0.7 | 0.33 | 0 | 0 | 0 | 0 | 0 |
| cta_falado_no_fim | 0.07 | 0 | 0 | 0 | 0 | 0.43 | 0 | 0 | 0 |
| pergunta_ao_publico_no_fim | 0.02 | 0 | 0 | 0.33 | 0 | 0 | 0 | 0 | 0 |
| possivel_loop_verbal | 0.05 | 0 | 0 | 0 | 0 | 0 | 0 | 0.2 | 0.17 |
| gancho_curiosidade | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gancho_contraintuitivo | 0.1 | 0.67 | 0 | 0 | 0 | 0.14 | 0.17 | 0 | 0 |
| gancho_risco_custo | 0.12 | 0 | 0.1 | 0.33 | 0 | 0 | 0.17 | 0.2 | 0.17 |
| gancho_especificidade | 0.26 | 0.67 | 0.3 | 0.33 | 0 | 0.43 | 0.33 | 0 | 0 |
| gancho_identidade | 0.02 | 0 | 0 | 0 | 0 | 0.14 | 0 | 0 | 0 |
| gancho_in_media_res | 0.05 | 0 | 0 | 0 | 0 | 0 | 0 | 0.2 | 0.17 |
| gancho_erro | 0.02 | 0.33 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gancho_transformacao | 0.02 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0.17 |
| gancho_pergunta | 0.4 | 0.33 | 0.1 | 0.33 | 1 | 0.29 | 0.67 | 0.2 | 0.83 |
| gancho_urgencia | 0.02 | 0 | 0 | 0 | 0 | 0 | 0.17 | 0 | 0 |
| gancho_autoridade | 0.02 | 0.33 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| gancho_superlativo | 0.14 | 0 | 0.4 | 0.67 | 0 | 0 | 0 | 0 | 0 |
| gancho_apresenta_personagem | 0.17 | 0 | 0.2 | 0.67 | 0 | 0.29 | 0 | 0 | 0.17 |

## Características visuais presentes
| Característica (fração dos vídeos) | Geral | autoridade | curiosidade | edutainment | gaming | motion | podcast | react | talkshow |
|---|---|---|---|---|---|---|---|---|---|
| tem_legenda_dinamica | 0.67 | 0.67 | 1 | 0.33 | 0 | 0.43 | 1 | 0.33 | 0.83 |
| legenda_com_caixa | 0.35 | 0 | 1 | 0.33 | 0 | 0.14 | 0.5 | 0 | 0 |
| legenda_com_cor_de_destaque | 0.28 | 0.33 | 0.2 | 0 | 0 | 0.29 | 0 | 0.33 | 0.83 |
| titulo_fixo_na_tela | 0.21 | 0 | 0.3 | 0 | 0 | 0.14 | 0 | 0.83 | 0 |
| tela_dividida | 0.33 | 0.33 | 0 | 0.33 | 0.5 | 0.43 | 0 | 1 | 0.33 |
| trechos_pb | 0.14 | 0.33 | 0.1 | 0 | 0.5 | 0.29 | 0 | 0 | 0.17 |
| congelamento | 0.47 | 0 | 0.5 | 0.33 | 1 | 1 | 0 | 0.5 | 0.33 |
| possivel_loop_visual | 0.07 | 0 | 0 | 0 | 0 | 0.29 | 0 | 0.17 | 0 |
| cartela_final | 0.07 | 0 | 0 | 0.33 | 0 | 0 | 0 | 0 | 0.33 |
