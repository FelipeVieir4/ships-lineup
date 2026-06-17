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
    if (!file || !file.name.endsWith('.html')) {
        alert('Envie um arquivo HTML.')
        return
    }

    const reader = new FileReader()
    reader.readAsText(file, "UTF-8")
    reader.onload = (e) => {
        const ships = parseLineUp(e.target.result)
        const validated = validarCronologia(ships)
        renderReport(validated)
    }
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
function renderShips(ships) {
  const list = document.getElementById('ships-list')

  list.innerHTML = ships.map((ship, i) => {
    const statusLabel = {
      'atracado': 'Atracado',
      'previsto':  'Previsto',
      'sem-prev':  'Sem previsão'
    }[ship.status]

    const intervaloHtml = ship.intervalo !== null
      ? `<span class="interval-badge ${ship.intervalo <= 24 ? 'ok' : 'warn'}">
           ⏱ ${ship.intervalo}h ETA→ETB
         </span>`
      : `<span class="interval-badge unknown">Intervalo indisponível</span>`

    const alertasHtml = ship.alertas.length > 0
      ? `<div class="ship-alertas">
          ${ship.alertas.map(a => `<div class="alerta">⚠ ${a}</div>`).join('')}
        </div>`
      : ''

    const cargosHtml = ship.cargos.length > 0
      ? `<div class="ship-cargos">
          ${ship.cargos.map(c => `
            <div class="cargo-tag">
              <strong>${c.cliente}</strong>
              ${c.mercadoria} · ${c.tonelagem} t · ${c.destino}
            </div>
          `).join('')}
        </div>`
      : ''

    return `
      <div class="ship-card ${ship.alertas.length > 0 ? 'has-alerta' : ''}">

        <div class="ship-order">${i + 1}</div>

        <div class="ship-info">
          <h2>
            ${ship.nome}
            <span class="status-badge ${ship.status}">${statusLabel}</span>
          </h2>
          <div class="ship-meta">
            <span><strong>PN</strong> ${ship.pn}</span>
            <span><strong>Viagem</strong> ${ship.viagem || '—'}</span>
            <span><strong>Origem</strong> ${ship.origem || '—'}</span>
            <span><strong>Berço</strong> ${ship.berco || '—'}</span>
            <span><strong>Agente</strong> ${ship.agente || '—'}</span>
          </div>
        </div>

        <div class="ship-dates">
          <div class="date-row">
            <span class="dt-label">ETA</span>
            <span class="dt-value">${ship.eta || '—'}</span>
          </div>
          <div class="date-row">
            <span class="dt-label">ETB</span>
            <span class="dt-value">${ship.etb || '—'}</span>
          </div>
          <div class="date-row">
            <span class="dt-label">ETS</span>
            <span class="dt-value">${ship.ets || '—'}</span>
          </div>
          ${intervaloHtml}
        </div>

        ${alertasHtml}
        ${cargosHtml}

      </div>
    `
  }).join('')
}