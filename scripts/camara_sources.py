"""Source-specific discovery and documentary evidence for the Câmara monitor."""

from datetime import date, datetime, timedelta, timezone
import re
from urllib.parse import unquote, urljoin, urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
try:
    SAO_PAULO = ZoneInfo('America/Sao_Paulo')
except ZoneInfoNotFoundError:
    SAO_PAULO = timezone(timedelta(hours=-3))

from amendments_source import Parser, clean, date_iso, decode
from check_official_sources import parse_html
from official_http import check_url

CAMARA_HOST = 'www2.camara.leg.br'
CONSTITUTION_INDEX = f'https://{CAMARA_HOST}/atividade-legislativa/legislacao/constituicao1988'
CAMARA_PATHS = {
    'civil': ('/legin/fed/lei/2002/lei-10406-10-janeiro-2002-432893-normaatualizada-pl.html',),
    'penal': ('/legin/fed/declei/1940-1949/decreto-lei-2848-7-dezembro-1940-412868-normaatualizada-pe.html',),
    'cpc': ('/legin/fed/lei/2015/lei-13105-16-marco-2015-780273-normaatualizada-pl.html',),
    'cdc': ('/legin/fed/lei/1990/lei-8078-11-setembro-1990-365086-normaatualizada-pl.html',),
    'ctn': ('/legin/fed/lei/1960-1969/lei-5172-25-outubro-1966-358971-normaatualizada-pl.html',),
    'cpp': ('/legin/fed/declei/1940-1949/decreto-lei-3689-3-outubro-1941-322206-normaatualizada-pe.html',),
    'eca': ('/legin/fed/lei/1990/lei-8069-13-julho-1990-372211-normaatualizada-pl.html',),
    'lep': ('/legin/fed/lei/1980-1987/lei-7210-11-julho-1984-356938-normaatualizada-pl.html',),
    'maria-penha': ('/legin/fed/lei/2006/lei-11340-7-agosto-2006-545133-normaatualizada-pl.html',),
    'improbidade': ('/legin/fed/lei/1992/lei-8429-2-junho-1992-357452-normaatualizada-pl.html',),
    'licitacoes': ('/legin/fed/lei/2021/lei-14133-1-abril-2021-791222-normaatualizada-pl.html',),
    'clt': ('/legin/fed/declei/1940-1949/decreto-lei-5452-1-maio-1943-415500-normaatualizada-pe.html',),
    'ctb': ('/legin/fed/lei/1997/lei-9503-23-setembro-1997-372348-normaatualizada-pl.html',),
    'lgpd': ('/legin/fed/lei/2018/lei-13709-14-agosto-2018-787077-normaatualizada-pl.html',),
    'eoab': ('/legin/fed/lei/1994/lei-8906-4-julho-1994-349751-normaatualizada-pl.html',),
    'juizados-especiais': ('/legin/fed/lei/1995/lei-9099-26-setembro-1995-348608-normaatualizada-pl.html',),
    'eleitoral': ('/legin/fed/lei/1960-1969/lei-4737-15-julho-1965-356297-normaatualizada-pl.html',),
    'florestal': ('/legin/fed/lei/2012/lei-12651-25-maio-2012-613076-normaatualizada-pl.html',),
    'cpm': ('/legin/fed/declei/1960-1969/decreto-lei-1001-21-outubro-1969-376258-normaatualizada-pe.html',),
    'cppm': ('/legin/fed/declei/1960-1969/decreto-lei-1002-21-outubro-1969-376259-normaatualizada-pe.html',),
    'lpi': ('/legin/fed/lei/1996/lei-9279-14-maio-1996-374644-normaatualizada-pl.html',),
    'cba': ('/legin/fed/lei/1980-1987/lei-7565-19-dezembro-1986-368177-normaatualizada-pl.html',),
    'mineracao': ('/legin/fed/declei/1960-1969/decreto-lei-227-28-fevereiro-1967-376017-normaatualizada-pe.html',),
    'aguas': ('/legin/fed/decret/1930-1939/decreto-24643-10-julho-1934-498122-normaatualizada-pe.html',),
    'telecomunicacoes': ('/legin/fed/lei/1960-1969/lei-4117-27-agosto-1962-353835-normaatualizada-pl.html',),
    'fauna': ('/legin/fed/lei/1960-1969/lei-5197-3-janeiro-1967-364679-normaatualizada-pl.html',),
    'sanitario-df': ('/legin/fed/lei/1960-1969/lei-5027-14-junho-1966-368573-normaatualizada-pl.html',),
    'cidade': ('/legin/fed/lei/2001/lei-10257-10-julho-2001-327901-normaatualizada-pl.html',),
    'desarmamento': ('/legin/fed/lei/2003/lei-10826-22-dezembro-2003-490580-normaatualizada-pl.html',),
    'migracao': ('/legin/fed/lei/2017/lei-13445-24-maio-2017-784925-publicacaooriginal-152812-pl.html',),
    'idoso': ('/legin/fed/lei/2003/lei-10741-1-outubro-2003-497511-normaatualizada-pl.html',),
    'igualdade-racial': ('/legin/fed/lei/2010/lei-12288-20-julho-2010-607324-normaatualizada-pl.html',),
    'indio': ('/legin/fed/lei/1970-1979/lei-6001-19-dezembro-1973-376325-normaatualizada-pl.html',),
    'juventude': ('/legin/fed/lei/2013/lei-12852-5-agosto-2013-776713-normaatualizada-pl.html',),
    'metropole': ('/legin/fed/lei/2015/lei-13089-12-janeiro-2015-780060-normaatualizada-pl.html',),
    'militares': ('/legin/fed/lei/1980-1987/lei-6880-9-dezembro-1980-356681-normaatualizada-pl.html',),
    'museus': ('/legin/fed/lei/2009/lei-11904-14-janeiro-2009-585365-normaatualizada-pl.html',),
    'microempresa': ('/legin/fed/leicom/2006/leicomplementar-123-14-dezembro-2006-548099-normaatualizada-pl.html',),
    'pessoa-cancer': ('/legin/fed/lei/2021/lei-14238-19-novembro-2021-791976-publicacaooriginal-163900-pl.html',),
    'pcd': ('/legin/fed/lei/2015/lei-13146-6-julho-2015-781174-normaatualizada-pl.html',),
    'refugiados': ('/legin/fed/lei/1997/lei-9474-22-julho-1997-365390-publicacaooriginal-1-pl.html',),
    'terra': ('/legin/fed/lei/1960-1969/lei-4504-30-novembro-1964-377628-normaatualizada-pl.html',),
    'lindb': ('/legin/fed/declei/1940-1949/decreto-lei-4657-4-setembro-1942-414605-normaatualizada-pe.html',),
    'inquilinato': ('/legin/fed/lei/1991/lei-8245-18-outubro-1991-322506-normaatualizada-pl.html',),
    'registros-publicos': ('/legin/fed/lei/1970-1979/lei-6015-31-dezembro-1973-357511-normaatualizada-pl.html',),
    'alimentos': ('/legin/fed/lei/1960-1969/lei-5478-25-julho-1968-358589-normaatualizada-pl.html',),
    'bem-familia': ('/legin/fed/lei/1990/lei-8009-29-marco-1990-366074-normaatualizada-pl.html',),
    'marco-civil': ('/legin/fed/lei/2014/lei-12965-23-abril-2014-778630-normaatualizada-pl.html',),
    'direitos-autorais': ('/legin/fed/lei/1998/lei-9610-19-fevereiro-1998-365399-normaatualizada-pl.html',),
    'adi-adc': ('/legin/fed/lei/1999/lei-9868-10-novembro-1999-369587-normaatualizada-pl.html',),
    'adpf': ('/legin/fed/lei/1999/lei-9882-3-dezembro-1999-369889-publicacaooriginal-1-pl.html',),
    'mandado-seguranca': ('/legin/fed/lei/2009/lei-12016-7-agosto-2009-590271-normaatualizada-pl.html',),
    'mandado-injuncao': ('/legin/fed/lei/2016/lei-13300-23-junho-2016-783275-publicacaooriginal-150634-pl.html',),
    'habeas-data': ('/legin/fed/lei/1997/lei-9507-12-novembro-1997-365372-normaatualizada-pl.html',),
    'acao-popular': ('/legin/fed/lei/1960-1969/lei-4717-29-junho-1965-377818-normaatualizada-pl.html',),
    'lei-sumulas-vinculantes': ('/legin/fed/lei/2006/lei-11417-19-dezembro-2006-548408-publicacaooriginal-63540-pl.html',),
    'lai': ('/legin/fed/lei/2011/lei-12527-18-novembro-2011-611802-normaatualizada-pl.html',),
    'drogas': ('/legin/fed/lei/2006/lei-11343-23-agosto-2006-545399-normaatualizada-pl.html',),
    'hediondos': ('/legin/fed/lei/1990/lei-8072-25-julho-1990-372192-normaatualizada-pl.html',),
    'contravencoes': ('/legin/fed/declei/1940-1949/decreto-lei-3688-3-outubro-1941-413573-normaatualizada-pe.html',),
    'abuso-autoridade': ('/legin/fed/lei/2019/lei-13869-5-setembro-2019-789094-normaatualizada-pl.html',),
    'org-criminosas': ('/legin/fed/lei/2013/lei-12850-2-agosto-2013-776714-normaatualizada-pl.html',),
    'lavagem-capitais': ('/legin/fed/lei/1998/lei-9613-3-marco-1998-372359-normaatualizada-pl.html',),
    'interceptacao': ('/legin/fed/lei/1996/lei-9296-24-julho-1996-349049-normaatualizada-pl.html',),
    'prisao-temporaria': ('/legin/fed/lei/1989/lei-7960-21-dezembro-1989-365581-normaatualizada-pl.html',),
    'tortura': ('/legin/fed/lei/1997/lei-9455-7-abril-1997-349431-normaatualizada-pl.html',),
    'racismo': ('/legin/fed/lei/1989/lei-7716-5-janeiro-1989-356354-normaatualizada-pl.html',),
    'crimes-ambientais': ('/legin/fed/lei/1998/lei-9605-12-fevereiro-1998-365397-normaatualizada-pl.html',),
    'acao-civil-publica': ('/legin/fed/lei/1980-1987/lei-7347-24-julho-1985-356939-normaatualizada-pl.html',),
    'execucao-fiscal': ('/legin/fed/lei/1980-1987/lei-6830-22-setembro-1980-366127-normaatualizada-pl.html',),
    'jef': ('/legin/fed/lei/2001/lei-10259-12-julho-2001-330060-normaatualizada-pl.html',),
    'jefaz': ('/legin/fed/lei/2009/lei-12153-22-dezembro-2009-599017-publicacaooriginal-121417-pl.html',),
    'arbitragem': ('/legin/fed/lei/1996/lei-9307-23-setembro-1996-349058-normaatualizada-pl.html',),
    'mediacao': ('/legin/fed/lei/2015/lei-13140-26-junho-2015-781100-normaatualizada-pl.html',),
    'processo-adm': ('/legin/fed/lei/1999/lei-9784-29-janeiro-1999-322239-normaatualizada-pl.html',),
    'rju': ('/legin/fed/lei/1990/lei-8112-11-dezembro-1990-322161-normaatualizada-pl.html',),
    'lrf': ('/legin/fed/leicom/2000/leicomplementar-101-4-maio-2000-351480-normaatualizada-pl.html',),
    'concessoes': ('/legin/fed/lei/1995/lei-8987-13-fevereiro-1995-349810-normaatualizada-pl.html',),
    'ppp': ('/legin/fed/lei/2004/lei-11079-30-dezembro-2004-535279-normaatualizada-pl.html',),
    'anticorrupcao': ('/legin/fed/lei/2013/lei-12846-1-agosto-2013-776664-normaatualizada-pl.html',),
    'estatais': ('/legin/fed/lei/2016/lei-13303-30-junho-2016-783296-normaatualizada-pl.html',),
    'desapropriacao': ('/legin/fed/declei/1940-1949/decreto-lei-3365-21-junho-1941-413383-normaatualizada-pe.html',),
    'falencias': ('/legin/fed/lei/2005/lei-11101-9-fevereiro-2005-535663-normaatualizada-pl.html',),
    'lei-sa': ('/legin/fed/lei/1970-1979/lei-6404-15-dezembro-1976-368447-normaatualizada-pl.html',),
    'cheque': ('/legin/fed/lei/1980-1987/lei-7357-2-setembro-1985-356973-normaatualizada-pl.html',),
    'duplicatas': ('/legin/fed/lei/1960-1969/lei-5474-18-julho-1968-358584-normaatualizada-pl.html',),
    'liberdade-economica': ('/legin/fed/lei/2019/lei-13874-20-setembro-2019-789149-normaatualizada-pl.html',),
    'beneficios-prev': ('/legin/fed/lei/1991/lei-8213-24-julho-1991-363650-normaatualizada-pl.html',),
    'custeio-prev': ('/legin/fed/lei/1991/lei-8212-24-julho-1991-363647-normaatualizada-pl.html',),
    'loas': ('/legin/fed/lei/1993/lei-8742-7-dezembro-1993-363163-normaatualizada-pl.html',),
    'fgts': ('/legin/fed/lei/1990/lei-8036-11-maio-1990-365155-normaatualizada-pl.html',),
    'greve': ('/legin/fed/lei/1989/lei-7783-28-junho-1989-372139-normaatualizada-pl.html',),
    'trabalho-domestico': ('/legin/fed/leicom/2015/leicomplementar-150-1-junho-2015-780907-normaatualizada-pl.html',),
    'estagio': ('/legin/fed/lei/2008/lei-11788-25-setembro-2008-581200-normaatualizada-pl.html',),
    'kandir': ('/legin/fed/leicom/1996/leicomplementar-87-13-setembro-1996-370965-normaatualizada-pl.html',),
    'iss': ('/legin/fed/leicom/2003/leicomplementar-116-31-julho-2003-492028-normaatualizada-pl.html',),
    'pnma': ('/legin/fed/lei/1980-1987/lei-6938-31-agosto-1981-366135-normaatualizada-pl.html',),
    'eleicoes': ('/legin/fed/lei/1997/lei-9504-30-setembro-1997-365408-normaatualizada-pl.html',),
    'inelegibilidades': ('/legin/fed/leicom/1990/leicomplementar-64-18-maio-1990-363991-normaatualizada-pl.html',),
    'seguros': ('/legin/fed/lei/2024/lei-15040-9-dezembro-2024-796661-publicacaooriginal-173706-pl.html',),
    'comercio-eletronico': ('/legin/fed/decret/2013/decreto-7962-15-marco-2013-775557-publicacaooriginal-139266-pe.html',),
    'sac': ('/legin/fed/decret/2026/decreto-13135-9-outubro-2026-800053-publicacaooriginal-181591-pe.html',),
    'planos-saude': ('/legin/fed/lei/1998/lei-9656-3-junho-1998-353439-normaatualizada-pl.html',),
    'reforma-tributaria-ibs-cbs': ('/legin/fed/leicom/2025/leicomplementar-214-16-janeiro-2025-796905-normaatualizada-pl.html',),
    'comite-gestor-ibs': ('/legin/fed/leicom/2026/leicomplementar-227-13-janeiro-2026-798657-normaatualizada-pl.html',),
    'terceirizacao': ('/legin/fed/lei/1970-1979/lei-6019-3-janeiro-1974-357401-normaatualizada-pl.html',),
    'aviso-previo': ('/legin/fed/lei/2011/lei-12506-11-outubro-2011-611572-publicacaooriginal-133781-pl.html',),
    'igualdade-salarial': ('/legin/fed/lei/2023/lei-14611-3-julho-2023-794396-publicacaooriginal-168317-pl.html',),
    'sinase': ('/legin/fed/lei/2012/lei-12594-18-janeiro-2012-612303-publicacaooriginal-134972-pl.html',),
    'escuta-especializada': ('/legin/fed/lei/2017/lei-13431-4-abril-2017-784569-normaatualizada-pl.html',),
    'henry-borel': ('/legin/fed/lei/2022/lei-14344-24-maio-2022-792692-normaatualizada-pl.html',),
    'eca-digital': ('/legin/fed/lei/2025/lei-15211-17-setembro-2025-797997-normaatualizada-pl.html',),
    'antifeminicidio': ('/legin/fed/lei/2024/lei-14994-9-outubro-2024-796445-publicacaooriginal-173328-pl.html',),
    'nao-e-nao': ('/legin/fed/lei/2023/lei-14786-28-dezembro-2023-795190-publicacaooriginal-170683-pl.html',),
    'minuto-seguinte': ('/legin/fed/lei/2013/lei-12845-1-agosto-2013-776663-normaatualizada-pl.html',),
}
CAMARA_IDS = ('cf', *CAMARA_PATHS)
CONSTITUTION_FILES = urlsplit(CONSTITUTION_INDEX).path + '/arquivos/'
CONSTITUTION_NAMES = {
    'cf': re.compile(r'ConstituicaoTextoAtualizado[_ -]EC[_ -]+[0-9]+\.html?', re.I),
    'adct': re.compile(r'(?:constituicao-adct-de-1988|constituicao\.adct de 1988)[_ -]+ec[_ -]+[0-9]+\.html?', re.I),
}
LAW_15371_URL = (
    f'https://{CAMARA_HOST}/legin/fed/lei/2026/'
    'lei-15371-31-marco-2026-798908-publicacaooriginal-178711-pl.html'
)
ARTICLE_392_D = re.compile(
    r"""['‘“]((?:Art\. 392-D\.)\s+.+?)['’”](?=\s*$|\s+(?:\(NR\)\s+)?['‘“]Art\.\s+[0-9])"""
)
EFFECTIVE_CLAUSE = re.compile(
    r'Art\. 14\. Esta Lei entra em vigor no dia [0-9]{1,2}º? de [a-zç]+ de [0-9]{4}\.', re.I
)
DOU_NOTICE = re.compile(
    r'Este texto não substitui o original publicado no Diário Oficial da União - Seção 1 de [0-9]{1,2}/[0-9]{1,2}/[0-9]{4}\.?'
)
CONSOLIDATION_REFERENCE = re.compile(
    r'Art\. 392-D\.\s+\(Vide Lei nº 15\.371, de 31/3/2026\)', re.I
)


def constitution_links(raw, encoding):
    html, details = decode(raw, 'charset=' + encoding if encoding else '')
    if details.get('alerta'):
        raise ValueError('Codificação do índice de Constituição e ADCT não reconhecida.')
    links = {key: set() for key in CONSTITUTION_NAMES}
    for anchor in Parser(html).root.all('a'):
        if clean(anchor.text()).casefold() != 'formato html':
            continue
        url = urljoin(CONSTITUTION_INDEX + '/', anchor.attrs.get('href', ''))
        path = unquote(urlsplit(url).path)
        if not path.startswith(CONSTITUTION_FILES):
            continue
        filename = path.removeprefix(CONSTITUTION_FILES)
        for key, pattern in CONSTITUTION_NAMES.items():
            if pattern.fullmatch(filename):
                check_url(url, {CAMARA_HOST})
                links[key].add(url)
    if any(len(found) != 1 for found in links.values()):
        raise ValueError('O índice da Câmara não apresenta um único HTML identificado para Constituição e ADCT.')
    return [next(iter(links[key])) for key in ('cf', 'adct')]


def publication_392_d(raw, encoding):
    blocks = parse_html(raw, encoding)['blocks']
    text = [''.join(run['text'] for run in block) for block in blocks if not any(run['deleted'] for run in block)]
    if text.count('LEI Nº 15.371, DE 31 DE MARÇO DE 2026') != 1:
        raise ValueError('Identidade da publicação original da Lei 15.371/2026 não confirmada.')

    provisions = [match[1] for block in text for match in ARTICLE_392_D.finditer(block)]
    clauses = [block for block in text if EFFECTIVE_CLAUSE.fullmatch(block)]
    notices = [block for block in text if DOU_NOTICE.fullmatch(block)]
    if len(provisions) != 1 or len(clauses) != 1 or len(notices) != 1:
        raise ValueError('Redação do art. 392-D, cláusula de vigência ou data de publicação não identificada.')
    published = date.fromisoformat(date_iso(notices[0]) or '')
    effective = date.fromisoformat(date_iso(clauses[0]) or '')
    if effective < published:
        raise ValueError('A cláusula de vigência antecede a data declarada de publicação.')
    return {
        'publishedOn': published.isoformat(),
        'declaredEffectiveOn': effective.isoformat(),
        'effectiveClause': clauses[0],
        'text': provisions[0],
    }


def references_392_d(difference):
    if (difference['kind'] != 'unmatched' or difference['articleId'] != '392-D'
            or difference['scope'] != 'main' or difference['before'] is not None):
        return False
    paragraphs = difference['after']['paragraphs']
    return len(paragraphs) == 1 and not any(run['deleted'] for run in paragraphs[0]['runs']) and bool(
        CONSOLIDATION_REFERENCE.fullmatch(''.join(run['text'] for run in paragraphs[0]['runs']))
    )


def publication_kind(evidence, checked_at):
    day = datetime.fromisoformat(checked_at).astimezone(SAO_PAULO).date()
    return (
        'published_future_effect' if day < date.fromisoformat(evidence['declaredEffectiveOn'])
        else 'published_text_pending_review'
    )
