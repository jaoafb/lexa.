import unittest
from import_tribunal_sumulas import group_tst_entries, split_stj_revision, stj_heading_status, split_stj_cancel_history


class TribunalParsingTests(unittest.TestCase):
    def test_excluded_families_and_sections_end_entries(self):
        result = group_tst_entries([
            'SUM-463 Título', 'Texto da súmula.',
            'Orientação Jurisprudencial', 'do', 'Tribunal Superior do Trabalho',
            'Tribunal Pleno/Órgão Especial', 'OJ-TP/OE-1 Outro título', 'Outra OJ.',
            'OJ-SDI1-1 Primeiro título', 'Texto SBDI.',
            'OJ-SDI1T-79 Transitória', 'Texto transitório.',
            'Orientação Jurisprudencial', 'do', 'Tribunal Superior do Trabalho', 'SBDI-II',
            'OJ-SDI2-158 Outro título', 'Texto SBDI-II.',
            'Orientação Jurisprudencial', 'do', 'Tribunal Superior do Trabalho', 'SDC',
            'OJ-SDC-38 Última OJ', 'Texto da OJ.',
            'Precedentes Normativos', 'SDC', 'PN-1 Outro precedente', 'Texto PN.',
            'Índice Remissivo', 'SUM-463 Índice', 'Não incorporar.',
        ])
        for family, expected in [('SUM', 'Texto da súmula.'), ('OJ-SDI1', 'Texto SBDI.'),
                                 ('OJ-SDI1T', 'Texto transitório.'), ('OJ-SDI2', 'Texto SBDI-II.'),
                                 ('OJ-SDC', 'Texto da OJ.')]:
            self.assertEqual(len(result[family]), 1)
            self.assertEqual(result[family][0]['enun_lines'], [expected])
        self.assertNotIn('PN', result)
        self.assertNotIn('OJ-TP/OE', result)

    def test_history_preserved_until_next_document(self):
        result = group_tst_entries(['SUM-10 Título', 'Enunciado.', 'Histórico: Nota 0']
                                   + [f'Nota {i}' for i in range(1, 15)]
                                   + ['OJ-TP/OE-1 Fora de escopo', 'Não incorporar.'])
        self.assertEqual(result['SUM'][0]['hist_lines'], [f'Nota {i}' for i in range(15)])

    def test_heading_without_separator_closes_previous_entry(self):
        result = group_tst_entries([
            'SUM-227 Título', 'Primeiro texto.', 'Histórico: Nota anterior.',
            'SUM-228ADICIONAL (cancelada)', 'Segundo texto.',
            'SUM-229 Título', 'Terceiro texto.',
        ])
        self.assertEqual([item['num'] for item in result['SUM']], [227, 228, 229])
        self.assertEqual(result['SUM'][1]['header'], 'ADICIONAL (cancelada)')
        self.assertEqual(result['SUM'][1]['enun_lines'], ['Segundo texto.'])
        self.assertEqual(result['SUM'][0]['hist_lines'], ['Nota anterior.'])

    def test_stj_explicit_editorial_revision_is_separate(self):
        variants = [
            'SÚMULA REVISADA: Nota. REDAÇÃO ANTERIOR: Texto antigo.',
            'A Terceira Seção, na sessão ordinária de data, deliberou pela ALTERAÇÃO do enunciado. REDAÇÃO ANTERIOR (decisão): Texto anterior.',
            '(*) . (*) - Nota da sessão. REDAÇÃO ANTERIOR: Texto anterior.',
        ]
        for note in variants:
            with self.subTest(note=note):
                self.assertEqual(split_stj_revision('Enunciado vigente. ' + note), ('Enunciado vigente.', note))
        literal = 'Aplica-se a redação anterior à lei citada.'
        self.assertEqual(split_stj_revision(literal), (literal, ''))

    def test_stj_status_is_own_heading_not_referenced_cancelled_sumula(self):
        self.assertEqual(stj_heading_status('SÚMULA 293\nEnunciado:\nTexto.\nReferências Legislativas:\nSÚMULA CANCELADA', 293), '')
        self.assertEqual(stj_heading_status('SÚMULA 222 (SÚMULA CANCELADA)\nEnunciado:\nTexto.', 222), 'Cancelada')
        self.assertEqual(stj_heading_status('SÚMULA 357 (SÚMULA REVOGADA)\nEnunciado:\nTexto.', 357), 'Revogada')

    def test_stj_cancel_history_is_not_the_enunciado(self):
        note = 'A Primeira Seção, na sessão de 13 de novembro de 2024,\nCANCELOU a Súmula n. 222-STJ.'
        block = 'Enunciado original.\n' + note
        self.assertEqual(split_stj_cancel_history(block, True), ('Enunciado original.', note))
        self.assertEqual(split_stj_cancel_history(block, False), (block, ''))
        literal = 'O cancelamento, previsto em lei, não alcança determinada hipótese.'
        self.assertEqual(split_stj_cancel_history(literal, True), (literal, ''))
