//------------------ELEMENTOS-------------------------------
const dropZone = document.getElementById('drop-zone')
const fileInput = document.getElementById('file-input')
const report = document.getElementById('report')



//------------------DROP ZONE-------------------------------
dropZone.addEventListener('dragover', (e) => {
    e.preventDefault()
    dropZone.classList.add('dragover')
})

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover')
})

dropZone.addEventListener('drop', (e) => {
    e.preventDefault()
    dropZone.classList.remove('dragover')
    const file = e.dataTransfer.files[0]
    readFile(file)
})

fileInput.addEventListener('change', (e) => {
    readFile(e.target.files[0])
})

function readFile(file) {
    const nome = file?.name.toLowerCase() || ''
    const isHtml = nome.endsWith('.html')
    const isXlsx = nome.endsWith('.xlsx')

    if (!isHtml && !isXlsx) {
        alert('Envie um arquivo HTML ou XLSX.')
        return
    }

    const reader = new FileReader()

    if (isHtml) {
        reader.readAsText(file, "UTF-8")
        reader.onload = (e) => {
            const ships = filtrarEncerrados(parseLineUp(e.target.result))
            const validated = validarCronologia(ships)
            renderReport(validated)
        }
    } else {
        reader.readAsArrayBuffer(file)
        reader.onload = (e) => {
            const ships = filtrarEncerrados(parseLineUpXlsx(e.target.result))
            const validated = validarCronologia(ships)
            renderReport(validated)
        }
    }
}

// Navio com ETS no passado já zarpou: não entra na análise de lineup
function filtrarEncerrados(ships) {
    const hoje = new Date()
    return ships.filter(ship => {
        const data = parseDataLineUp(ship.ets)
        return !data || data >= hoje
    })
}

function parseDataLineUp(str) {
    if (!str) return null
    const lower = str.toLowerCase()
    if (lower.includes('atracado') || lower.includes('sem')) return null
    const [data, hora] = str.split(' ')
    if (!data) return null
    const [d, m, a] = data.split('/')
    const date = new Date(`${a}-${m}-${d}T${hora || '00:00'}:00`)
    return isNaN(date.getTime()) ? null : date
}


// ─── PARSER ──────────────────────────────────────────────
function parseLineUp(htmlString) {
    // Cria um DOM virtual sem executar scripts
    const parser = new DOMParser()
    const doc = parser.parseFromString(htmlString, 'text/html')

    // Pega todas as linhas de dados dos navios
    // São as <tr> que contém <td class="rptTDLabelLft3">
    const rows = [...doc.querySelectorAll('tr')].filter(tr =>
        tr.querySelector('td.rptTDLabelLft3')
    )

    const ships = rows.map(row => {
        const cells = [...row.querySelectorAll('td.rptTDLabelLft3')]

        const eta = cells[5]?.textContent.trim()
        const etb = cells[6]?.textContent.trim()

        return {
            pn: cells[0]?.textContent.trim(),
            nome: cells[1]?.textContent.trim(),
            viagem: cells[2]?.textContent.trim(),
            esp: cells[3]?.textContent.trim(),
            origem: cells[4]?.textContent.trim(),
            eta: eta,
            etb: etb,
            ets: cells[7]?.textContent.trim(),
            agente: cells[8]?.textContent.trim(),
            berco: cells[9]?.textContent.trim(),
            status: detectStatus(eta),
            intervalo: calcIntervalo(eta, etb),
            cargos: parseCargos(row)
        }
    })

    return ships
}

function detectStatus(eta) {
    if (!eta) return 'sem-prev'
    if (eta.toLowerCase().includes('atracado')) return 'atracado'
    if (eta.toLowerCase().includes('sem')) return 'sem-prev'
    return 'previsto'
}

function calcIntervalo(eta, etb) {
    // Se qualquer um dos dois não for uma data real, não calcula
    if (!eta || !etb) return null
    if (eta.toLowerCase().includes('atracado')) return null
    if (eta.toLowerCase().includes('sem')) return null
    if (etb.toLowerCase().includes('sem')) return null

    // Formato do Portocel: "DD/MM/YYYY HH:MM"
    const parseData = (str) => {
        const [data, hora] = str.split(' ')
        const [d, m, a] = data.split('/')
        return new Date(`${a}-${m}-${d}T${hora}:00`)
    }

    const diff = parseData(etb) - parseData(eta)
    const horas = Math.round(diff / 1000 / 60 / 60)
    return horas
}

// ─── PARSER XLSX ─────────────────────────────────────────
// Colunas esperadas, na ordem: PN | NOME DO NAVIO | ETA | ETB | ETC | ETS | CARGA | CLIENTE | VOLUME | Berço | Carga no Mês (MT)
function parseLineUpXlsx(arrayBuffer) {
    const workbook = XLSX.read(arrayBuffer, { type: 'array' })
    const sheet = workbook.Sheets[workbook.SheetNames[0]]

    // raw:false pede ao SheetJS o texto já formatado da célula (ex: "02/06/2026 05:30")
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' })
    const dataRows = rows.slice(1).filter(r => r.some(c => String(c).trim() !== ''))

    const shipsByKey = new Map()
    const ships = []

    dataRows.forEach(r => {
        const pn = String(r[0] ?? '').trim()
        const navio = String(r[1] ?? '').trim()
        if (!navio) return

        // Mesmo navio pode ocupar várias linhas (uma por carga/cliente)
        const key = `${pn}|${navio}`
        let ship = shipsByKey.get(key)

        if (!ship) {
            ship = {
                pn,
                nome: navio,
                viagem: '',
                esp: '',
                origem: '',
                eta: String(r[2] ?? '').trim(),
                etb: String(r[3] ?? '').trim(),
                etc: String(r[4] ?? '').trim(),
                ets: String(r[5] ?? '').trim(),
                agente: '',
                berco: String(r[9] ?? '').trim(),
                cargos: []
            }
            shipsByKey.set(key, ship)
            ships.push(ship)
        }

        ship.cargos.push({
            cliente: String(r[7] ?? '').trim(),
            mercadoria: String(r[6] ?? '').trim(),
            tonelagem: String(r[8] ?? '').trim(),
            destino: ''
        })
    })

    ships.forEach(ship => {
        ship.status = detectStatusXlsx(ship.eta, ship.etb)
        ship.intervalo = calcIntervalo(ship.eta, ship.etb)
    })

    return ships
}

// Sem texto "Atracado"/"Sem previsão" como no relatório HTML: deriva pelo ETB x agora
function detectStatusXlsx(eta, etb) {
    if (!eta && !etb) return 'sem-prev'
    if (!etb) return 'previsto'

    const [data, hora] = etb.split(' ')
    if (!data) return 'sem-prev'
    const [d, m, a] = data.split('/')
    const etbDate = new Date(`${a}-${m}-${d}T${hora || '00:00'}:00`)
    if (isNaN(etbDate.getTime())) return 'sem-prev'

    return etbDate < new Date() ? 'atracado' : 'previsto'
}

function parseCargos(row) {
    // A tabela de cargos fica dentro do último <td> do row
    const cargosRows = [...row.querySelectorAll('td.Zebra1')]

    // Agrupa de 4 em 4: cliente, mercadoria, tonelagem, destino
    const cargos = []
    for (let i = 0; i < cargosRows.length; i += 4) {
        cargos.push({
            cliente: cargosRows[i]?.textContent.trim(),
            mercadoria: cargosRows[i + 1]?.textContent.trim(),
            tonelagem: cargosRows[i + 2]?.textContent.trim(),
            destino: cargosRows[i + 3]?.textContent.trim(),
        })
    }
    return cargos
}

// ─── VALIDAÇÃO DE CRONOLOGIA ─────────────────────────────
function validarCronologia(ships) {
    // Separa só os navios com ETB real (data válida)
    const parseData = (str) => {
        if (!str || str.toLowerCase().includes('sem') || str.toLowerCase().includes('atracado')) return null
        const [data, hora] = str.split(' ')
        const [d, m, a] = data.split('/')
        return new Date(`${a}-${m}-${d}T${hora}:00`)
    }

    // Marca cada navio com suas datas parseadas
    const comDatas = ships.map((ship, index) => ({
        ...ship,
        _etaDate: parseData(ship.eta),
        _etbDate: parseData(ship.etb),
        ordemOriginal: index + 1,
        alertas: []
    }))

    // Regra 1: ETB não pode ser anterior à ETA do mesmo navio
    comDatas.forEach(ship => {
        if (ship._etaDate && ship._etbDate) {
            if (ship._etbDate < ship._etaDate) {
                ship.alertas.push('ETB anterior à própria ETA')
            }
        }
    })

    // Regra 2: a ordem de ETB deve respeitar a ordem de ETA
    // Pega só os que têm ETA real e ordena por ETA
    const comEta = comDatas
        .filter(s => s._etaDate)
        .sort((a, b) => a._etaDate - b._etaDate)

    // Pega só os que têm ETB real e ordena por ETB
    const comEtb = comDatas
        .filter(s => s._etbDate)
        .sort((a, b) => a._etbDate - b._etbDate)

    // Compara: o navio que chega primeiro deveria atracar primeiro
    comEtb.forEach((ship, posEtb) => {
        const posEta = comEta.findIndex(s => s.pn === ship.pn)
        if (posEta !== -1 && posEta !== posEtb) {
            ship.alertas.push(
                `Chega em ${posEta + 1}º pela ETA mas atracaria em ${posEtb + 1}º pela ETB`
            )
        }
    })

    // Regra 3: ETB de um navio não pode sobrepor ETB do anterior no mesmo berço
    const porBerco = {}
    comDatas
        .filter(s => s._etbDate && s.berco)
        .sort((a, b) => a._etbDate - b._etbDate)
        .forEach(ship => {
            const berco = ship.berco
            if (porBerco[berco]) {
                const anterior = porBerco[berco]
                if (ship._etbDate < anterior._etbDate) {
                    ship.alertas.push(`Conflito de ETB no berço ${berco} com ${anterior.nome}`)
                }
            }
            porBerco[berco] = ship
        })

    return comDatas
}


// ─── RENDER ──────────────────────────────────────────────
function renderReport(ships) {
  // Esconde drop zone, mostra report
  dropZone.hidden = true
  report.hidden   = false

  renderSummary(ships)
  renderShips(ships)
}

// ─── SUMMARY ─────────────────────────────────────────────
function renderSummary(ships) {
  const summary = document.getElementById('summary')

  const total       = ships.length
  const atracados   = ships.filter(s => s.status === 'atracado').length
  const previstos   = ships.filter(s => s.status === 'previsto').length
  const comAlerta   = ships.filter(s => s.alertas.length > 0).length
  const tonelagem   = ships.reduce((acc, s) => {
    s.cargos.forEach(c => {
      const val = parseFloat(c.tonelagem.replace(/\./g, '').replace(',', '.')) || 0
      acc += val
    })
    return acc
  }, 0)

  summary.innerHTML = `
    <div class="summary-card">
      <span class="label">Total de Navios</span>
      <span class="value">${total}</span>
    </div>
    <div class="summary-card">
      <span class="label">Atracados</span>
      <span class="value">${atracados}</span>
      <span class="sub">em operação</span>
    </div>
    <div class="summary-card">
      <span class="label">Previstos</span>
      <span class="value">${previstos}</span>
      <span class="sub">aguardando chegada</span>
    </div>
    <div class="summary-card">
      <span class="label">Tonelagem Total</span>
      <span class="value">${(tonelagem / 1000).toFixed(1)}k</span>
      <span class="sub">toneladas</span>
    </div>
    <div class="summary-card">
      <span class="label">Alertas</span>
      <span class="value" style="color: ${comAlerta > 0 ? 'var(--warning)' : 'var(--success)'}">${comAlerta}</span>
      <span class="sub">${comAlerta > 0 ? 'inconsistências encontradas' : 'cronologia ok'}</span>
    </div>
  `
}

// ─── SHIPS ───────────────────────────────────────────────
const STATUS_LABEL = {
  'atracado': 'Atracado',
  'previsto': 'Previsto',
  'sem-prev': 'Sem previsão'
}

function renderShips(ships) {
  const list = document.getElementById('ships-list')

  const porEta = ships.filter(s => s._etaDate).sort((a, b) => a._etaDate - b._etaDate)
  const porEtb = ships.filter(s => s._etbDate).sort((a, b) => a._etbDate - b._etbDate)
  const semPrevisao = ships.filter(s => !s._etaDate && !s._etbDate)

  list.innerHTML = `
    <div class="lineup-columns">
      <div class="lineup-col">
        <h3>Ordem de chegada <span class="col-sub">ETA</span></h3>
        ${renderColuna(porEta)}
      </div>
      <div class="lineup-col">
        <h3>Ordem de atracação <span class="col-sub">ETB</span></h3>
        ${renderColuna(porEtb)}
      </div>
    </div>
    ${semPrevisao.length > 0 ? `
      <div class="lineup-col sem-previsao">
        <h3>Sem previsão</h3>
        ${renderColuna(semPrevisao)}
      </div>
    ` : ''}
  `
}

function renderColuna(ships) {
  if (ships.length === 0) return '<p class="lineup-empty">Nenhum navio</p>'

  return ships.map((ship, i) => {
    const temAlerta = ship.alertas.length > 0

    const alertasHtml = temAlerta
      ? `<div class="row-alertas">${ship.alertas.map(a => `⚠ ${a}`).join('<br>')}</div>`
      : ''

    return `
      <div class="lineup-row ${temAlerta ? 'has-alerta' : ''}">
        <span class="row-pos">${i + 1}</span>
        <div class="row-main">
          <div class="row-title">
            <strong>${ship.nome}</strong>
            <span class="status-badge ${ship.status}">${STATUS_LABEL[ship.status]}</span>
          </div>
          <div class="row-meta">
            <span>ETA ${ship.eta || '—'}</span>
            <span>ETB ${ship.etb || '—'}</span>
            <span>Berço ${ship.berco || '—'}</span>
          </div>
          ${alertasHtml}
        </div>
      </div>
    `
  }).join('')
}