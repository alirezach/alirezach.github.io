--[[
site.lua: page components for alirezach.github.io

Pages place an empty div with an "x-" class where a component should go:

    ::: {.x-work show="home"}
    :::

The filter replaces it with HTML built from the YAML files in data/ (and, for
the CV, with LaTeX when the page is rendered to PDF). Content lives in data/,
layout lives here, styling in styles/site.scss, behaviour in filters/site.js.

Components
  x-now          current roles (data/cv.yml, entries that run to "present")
  x-usd          USD to rial chart (data/live.json, written by scripts/refresh-data.ts)
  x-work         project rows (data/projects.yml); show="home" or kind="data|analysis|tools"
  x-repos        public repositories that are not in data/projects.yml (data/live.json)
  x-teaching     courses and workshops (data/cv.yml: training)
  x-writing      writing published elsewhere (data/writing.yml); group="engare|blog_fa",
                 limit="4" shows the first four
  x-cv-head      CV header with contact links and the PDF button
  x-cv-focus     focus filter buttons for the web CV
  x-cv-timeline  roles and studies on a time axis
  x-cv-events    CV entries; section="experience|education|training|publications"
  x-cv-certs     certifications
  x-cv-aside     skills, tools, languages
]]

local stringify = pandoc.utils.stringify
local ptype = pandoc.utils.type

local IS_LATEX = FORMAT:match('latex') ~= nil
local IS_HTML = FORMAT:match('html') ~= nil

local GITHUB = 'https://github.com/alirezach/'
local CV_DATA = 'data/cv.yml'

-- ---------------------------------------------------------------- files ----

local function project_dir()
  if quarto and quarto.project and quarto.project.directory then
    return quarto.project.directory
  end
  return os.getenv('QUARTO_PROJECT_DIR') or '.'
end

local function read_file(rel)
  local f = io.open(project_dir() .. '/' .. rel, 'r')
  if not f then return nil end
  local s = f:read('a')
  f:close()
  return s
end

local cache = {}

-- YAML file -> metadata table (strings arrive as Markdown inlines).
local function load_yaml(rel)
  if cache[rel] == nil then
    local text = read_file(rel)
    local ok, doc = false, nil
    if text then
      ok, doc = pcall(pandoc.read, '---\n' .. text .. '\n---\n', 'markdown')
    end
    cache[rel] = (ok and doc and doc.meta) or false
    if text and not ok then
      io.stderr:write('site.lua: could not read ' .. rel .. '\n')
    end
  end
  return cache[rel] or nil
end

local function load_json(rel)
  if cache[rel] == nil then
    local text = read_file(rel)
    local ok, data = false, nil
    if text then ok, data = pcall(pandoc.json.decode, text, false) end
    cache[rel] = (ok and type(data) == 'table' and data) or false
  end
  return cache[rel] or nil
end

-- ----------------------------------------------------------------- text ----

local function esc(s)
  s = tostring(s or '')
  return (s:gsub('&', '&amp;'):gsub('<', '&lt;'):gsub('>', '&gt;'):gsub('"', '&quot;'))
end

local function text(v)
  if v == nil then return '' end
  if type(v) == 'string' then return v end
  return stringify(v)
end

local function present(v)
  return v ~= nil and text(v) ~= ''
end

local function as_inlines(v)
  local t = ptype(v)
  local inlines
  if t == 'Inlines' then
    inlines = v
  elseif t == 'Blocks' then
    inlines = pandoc.utils.blocks_to_inlines(v)
  else
    return pandoc.Inlines({ pandoc.Str(text(v)) })
  end
  -- line breaks in the YAML source are just spaces
  return inlines:walk({ SoftBreak = function() return pandoc.Space() end })
end

local function write_inlines(v, format)
  if v == nil then return '' end
  local out = pandoc.write(pandoc.Pandoc({ pandoc.Plain(as_inlines(v)) }), format)
  return (out:gsub('%s+$', ''))
end

local function html(v) return write_inlines(v, 'html') end

-- The CV template sets its text in 8-bit fonts, where these characters come
-- out as other glyphs unless they are written as LaTeX commands.
local TEX_SYMBOLS = {
  ['×'] = '\\texttimes{}',
  ['·'] = '\\textperiodcentered{}',
  ['°'] = '\\textdegree{}',
}

local function tex(v)
  local out = write_inlines(v, 'latex')
  for symbol, command in pairs(TEX_SYMBOLS) do
    out = out:gsub(symbol, command)
  end
  return out
end

-- A YAML value that may be one item or a list -> plain Lua array.
local function list(v)
  if v == nil then return {} end
  if ptype(v) == 'List' then return v end
  return { v }
end

local function tags_of(item)
  local out = {}
  for _, t in ipairs(list(item.tags)) do out[#out + 1] = text(t) end
  return out
end

local function commas(n)
  local s = tostring(math.floor(tonumber(n) + 0.5))
  local out = s:reverse():gsub('(%d%d%d)', '%1,'):reverse()
  return (out:gsub('^,', ''))
end

local MONTHS = { 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' }

-- "2026-12-02" -> "2 Dec 2026"
local function day_label(iso)
  local y, m, d = tostring(iso):match('^(%d+)-(%d+)-(%d+)$')
  if not y then return tostring(iso) end
  return tonumber(d) .. ' ' .. MONTHS[tonumber(m)] .. ' ' .. y
end

-- 198109 -> "Sep 1981"
local function month_label(key)
  key = tonumber(key)
  return MONTHS[key % 100] .. ' ' .. math.floor(key / 100)
end

-- "2024-10-09" -> "Oct 2024"
local function iso_month(iso)
  local y, m = tostring(iso):match('^(%d%d%d%d)-(%d%d)')
  if not y then return '' end
  return MONTHS[tonumber(m)] .. ' ' .. y
end

-- An email address is kept in two parts in the data: mail: [name, domain].
local function mail_address(item)
  local parts = list(item.mail)
  if #parts ~= 2 then return nil end
  return text(parts[1]) .. '@' .. text(parts[2])
end

-- The address as the web page carries it: its characters in reverse order,
-- each as two hexadecimal digits. filters/site.js turns it back.
local function scramble(s)
  local out = {}
  for i = #s, 1, -1 do out[#out + 1] = string.format('%02x', s:byte(i)) end
  return table.concat(out)
end

-- "2024-10" -> 2024.75 ; "present" -> now
local function year_fraction(v)
  local s = text(v)
  if s == 'present' or s == '' then
    return tonumber(os.date('%Y')) + (tonumber(os.date('%m')) - 0.5) / 12
  end
  local y, m = s:match('^(%d%d%d%d)-(%d%d)')
  if y then return tonumber(y) + (tonumber(m) - 1) / 12 end
  return tonumber(s:match('%d%d%d%d'))
end

local function org_html(item)
  local parts = {}
  for _, o in ipairs(list(item.org)) do parts[#parts + 1] = html(o) end
  local joined = table.concat(parts, ', ')
  if present(item.url) and #parts == 1 then
    return '<a href="' .. esc(text(item.url)) .. '">' .. joined .. '</a>'
  end
  return joined
end

local function raw_html(lines)
  return pandoc.RawBlock('html', table.concat(lines, '\n'))
end

-- ------------------------------------------------------------- home page ----

local components = {}

components['x-now'] = function()
  local cv = load_yaml(CV_DATA)
  if not cv then return {} end
  local out = { '<ul class="now" role="list">' }
  for _, e in ipairs(list(cv.experience)) do
    if text(e.to) == 'present' then
      local since = text(e.dates):gsub(' – present', '')
      out[#out + 1] = '<li class="now-row"><span class="now-role">' .. html(e.role) ..
        '</span><span class="now-org">' .. org_html(e) ..
        '</span><span class="now-since">since ' .. esc(since) .. '</span></li>'
    end
  end
  out[#out + 1] = '</ul>'
  return raw_html(out)
end

local SOURCE_NAMES = { bourseview = 'Bourseview', tgju = 'TGJU' }

components['x-usd'] = function()
  local live = load_json('data/live.json')
  local usd = live and live.usd
  if not (usd and usd.monthly and usd.latest and usd.first) then
    return raw_html({
      '<p class="usd-fallback">The chart appears once the site has been rendered with network access. ' ..
      'The data is on <a href="' .. GITHUB .. 'usd2Rials-tracker">GitHub</a>.</p>' })
  end
  local first_key = usd.monthly[1][1]
  local last_key = usd.monthly[#usd.monthly][1]
  local ratio = usd.latest.value / usd.first.value
  local magnitude = 10 ^ math.floor(math.log(ratio, 10) - 1)
  local rounded = math.floor(ratio / magnitude + 0.5) * magnitude

  local sources = {}
  for _, s in ipairs(usd.sources or {}) do sources[#sources + 1] = SOURCE_NAMES[s] or s end
  local source_note = #sources > 0 and ('; sources: ' .. esc(table.concat(sources, ', '))) or ''

  local payload = pandoc.json.encode({ monthly = usd.monthly, latest = usd.latest, first = usd.first })
  payload = payload:gsub('</', '<\\/')

  -- heading and links come from the project marked "home: chart"
  local head = {}
  local data = load_yaml('data/projects.yml')
  for _, p in ipairs(list(data and data.projects)) do
    if text(p.home) == 'chart' then
      local links = { '<a href="' .. GITHUB .. esc(text(p.repo)) .. '">Code and data</a>' }
      if present(p.live) then
        table.insert(links, 1, '<a href="' .. esc(text(p.live)) .. '">' ..
          esc(present(p.live_label) and text(p.live_label) or 'Live site') .. '</a>')
      end
      head = {
        '<div class="feature-head">',
        '<h3 class="work-name">' .. html(p.name) .. '</h3>',
        '<p class="work-summary">' .. html(p.summary) .. '</p>',
        '<p class="work-links">' .. table.concat(links, '') .. '</p>',
        '</div>',
      }
    end
  end

  return raw_html({
    '<div class="feature">',
    table.concat(head, '\n'),
    '<figure class="usd" data-usd>',
    '<div class="usd-top">',
    '<p class="usd-readout"><span class="usd-value" data-usd-value>' .. commas(usd.latest.value) ..
      '</span> <span class="usd-unit">rials for one US dollar</span> ' ..
      '<span class="usd-when" data-usd-when>' .. esc(day_label(usd.latest.date)) .. '</span></p>',
    '<div class="usd-scale" role="group" aria-label="Chart scale">',
    '<button type="button" class="chip" data-scale="log" aria-pressed="true">Log scale</button>',
    '<button type="button" class="chip" data-scale="linear" aria-pressed="false">Linear</button>',
    '</div>',
    '</div>',
    '<div class="usd-plot" data-usd-plot tabindex="0" role="img" aria-label="Line chart of the US dollar rate in rials, ' ..
      esc(month_label(first_key)) .. ' to ' .. esc(month_label(last_key)) .. '. It rises from ' ..
      commas(usd.first.value) .. ' to ' .. commas(usd.latest.value) .. ' rials."></div>',
    '<figcaption class="usd-caption">Monthly average of the free-market rate, ' .. esc(month_label(first_key)) ..
      ' to ' .. esc(month_label(last_key)) .. '. From ' .. commas(usd.first.value) .. ' to ' ..
      commas(usd.latest.value) .. ' rials: about ' .. commas(rounded) .. ' times the first recorded rate. ' ..
      'Data: <a href="' .. GITHUB .. 'usd2Rials-tracker">USD to rial archive</a>, ' .. commas(usd.rows or 0) ..
      ' daily rates' .. source_note .. '.</figcaption>',
    '<script type="application/json" data-usd-json>' .. payload .. '</script>',
    '</figure>',
    '</div>',
  })
end

local KIND_LABELS = { data = 'Open data', analysis = 'Analysis', tools = 'Tools' }

local function project_figure(p, live)
  local f = p.figure
  if not f then return nil end
  local value, unit = text(f.value), text(f.unit)
  local auto = text(f.auto)
  if live then
    if auto == 'usd-rows' and live.usd and live.usd.rows then
      value = commas(live.usd.rows)
    elseif auto == 'opendata-sources' and live.opendata then
      local total = 0
      for name, n in pairs(live.opendata) do
        if name ~= 'datasets' then total = total + n end
      end
      if total > 0 then value = commas(total) end
    end
  end
  return value, unit
end

components['x-work'] = function(div)
  local data = load_yaml('data/projects.yml')
  if not data then return {} end
  local live = load_json('data/live.json')
  local show = div.attributes.show
  local kind = div.attributes.kind
  -- The home page lists the projects that have a position (home: 1, 2, ...),
  -- in that order. The other pages keep the order of the file.
  local projects = {}
  for i, p in ipairs(list(data.projects)) do
    local position = tonumber(text(p.home))
    local keep = show ~= 'home' or position ~= nil
    if kind then keep = keep and text(p.kind) == kind end
    if keep then projects[#projects + 1] = { p = p, position = position or 0, index = i } end
  end
  if show == 'home' then
    table.sort(projects, function(a, b)
      if a.position ~= b.position then return a.position < b.position end
      return a.index < b.index
    end)
  end

  local out = { '<ul class="work" role="list">' }
  for _, entry in ipairs(projects) do
    local p = entry.p
    local repo = text(p.repo)
    local repo_url = GITHUB .. repo
    local live_url = present(p.live) and text(p.live) or nil
    local primary = live_url or repo_url

    local meta = { '<span class="work-kind">' .. esc(KIND_LABELS[text(p.kind)] or text(p.kind)) .. '</span>' }
    for _, s in ipairs(list(p.stack)) do meta[#meta + 1] = '<span>' .. html(s) .. '</span>' end
    local gh = live and live.github and live.github[repo]
    if gh and gh.stars and gh.stars >= 5 then
      meta[#meta + 1] = '<span class="work-stars" title="GitHub stars">' .. commas(gh.stars) .. ' stars</span>'
    end

    local name = html(p.name)
    if present(p.name_fa) then
      name = name .. ' <span class="work-fa" lang="fa" dir="rtl">' .. html(p.name_fa) .. '</span>'
    end
    local status = present(p.status) and (' <span class="work-status">' .. html(p.status) .. '</span>') or ''

    local links = {}
    if live_url then
      links[#links + 1] = '<a href="' .. esc(live_url) .. '">' ..
        esc(present(p.live_label) and text(p.live_label) or 'Live site') .. '</a>'
    end
    links[#links + 1] = '<a href="' .. esc(repo_url) .. '">Code</a>'

    local value, unit = project_figure(p, live)
    local figure = '<p class="work-figure"></p>'
    if value then
      figure = '<p class="work-figure"><span class="work-num">' .. esc(value) ..
        '</span> <span class="work-unit">' .. esc(unit) .. '</span></p>'
    end

    -- optional small bar chart (shares of the largest value)
    local bars = ''
    if p.breakdown then
      local parts, top = {}, 0
      for _, b in ipairs(list(p.breakdown)) do
        local n = tonumber(text(b.value)) or 0
        if live and live.opendata and live.opendata[text(b.key)] then n = live.opendata[text(b.key)] end
        parts[#parts + 1] = { label = html(b.label), n = n }
        top = math.max(top, n)
      end
      local li = {}
      for _, b in ipairs(parts) do
        li[#li + 1] = '<li><span>' .. b.label .. '</span><span class="work-bar" style="--share:' ..
          string.format('%.1f', top > 0 and b.n / top * 100 or 0) .. '%"></span><span class="work-bar-value">' ..
          commas(b.n) .. '</span></li>'
      end
      bars = '<ul class="work-bars" role="list">' .. table.concat(li, '') .. '</ul>'
    end

    out[#out + 1] = table.concat({
      '<li class="work-row" id="work-' .. esc(text(p.id)) .. '" data-kind="' .. esc(text(p.kind)) .. '">',
      '<span class="work-year">' .. html(p.year) .. '</span>',
      '<div class="work-body">',
      '<h3 class="work-name"><a class="work-link" href="' .. esc(primary) .. '">' .. name .. '</a>' .. status .. '</h3>',
      '<p class="work-summary">' .. html(p.summary) .. '</p>',
      bars,
      '<p class="work-meta">' .. table.concat(meta, '') .. '</p>',
      '</div>',
      figure,
      '<p class="work-links">' .. table.concat(links, '') .. '</p>',
      '</li>',
    }, '\n')
  end
  out[#out + 1] = '</ul>'
  return raw_html(out)
end

-- Repositories that exist only on GitHub: public, not a fork, not archived,
-- not one of the projects above and not in the skip list.
components['x-repos'] = function()
  local data = load_yaml('data/projects.yml')
  local live = load_json('data/live.json')
  local conf = (data and data.github_only) or {}
  local skip, notes = {}, conf.notes or {}
  for _, p in ipairs(list(data and data.projects)) do skip[text(p.repo):lower()] = true end
  for _, name in ipairs(list(conf.skip)) do skip[text(name):lower()] = true end

  local out = { '<ul class="rows" role="list">' }
  local shown = 0
  for _, r in ipairs((live and live.repos) or {}) do
    local name = type(r.name) == 'string' and r.name or ''
    if name ~= '' and not skip[name:lower()] then
      local note = notes[name] and html(notes[name]) or esc(type(r.description) == 'string' and r.description or '')
      local language = (type(r.language) == 'string' and r.language ~= '') and
        (' <span class="row-lang">' .. esc(r.language) .. '</span>') or ''
      local sub = ''
      if note ~= '' or language ~= '' then
        sub = '<span class="row-sub"><span dir="auto">' .. note .. '</span>' .. language .. '</span>'
      end
      out[#out + 1] = '<li class="row"><span class="row-date">' .. esc(tostring(r.pushed or ''):sub(1, 4)) ..
        '</span><span class="row-main"><span class="row-title"><a href="' .. GITHUB .. esc(name) .. '">' ..
        esc(name) .. '</a></span>' .. sub .. '</span></li>'
      shown = shown + 1
    end
  end
  out[#out + 1] = '</ul>'
  if shown == 0 then
    -- no list yet (first render without a network connection)
    return raw_html({ '<p class="usd-fallback">The list appears once the site has been rendered with network access.</p>' })
  end
  return raw_html(out)
end

components['x-teaching'] = function()
  local cv = load_yaml(CV_DATA)
  if not cv then return {} end
  local items = {}
  for i, t in ipairs(list(cv.training)) do items[i] = t end
  table.sort(items, function(a, b) return text(a.sort) > text(b.sort) end)
  local out = { '<ul class="rows" role="list">' }
  for _, t in ipairs(items) do
    local title = html(t.short or t.role)
    if present(t.url) then title = '<a href="' .. esc(text(t.url)) .. '">' .. title .. '</a>' end
    local sub = {}
    if present(t.kind) then sub[#sub + 1] = html(t.kind) end
    sub[#sub + 1] = org_html({ org = t.org })
    out[#out + 1] = '<li class="row"><span class="row-date">' .. html(present(t.dates) and t.dates or t.dates_web) ..
      '</span><span class="row-main"><span class="row-title">' .. title ..
      '</span><span class="row-sub">' .. table.concat(sub, ' · ') .. '</span></span></li>'
  end
  out[#out + 1] = '</ul>'
  return raw_html(out)
end

-- Address of a blog post without "index.html" and the closing slash, so that
-- the feed and data/writing.yml agree on it.
local function post_key(url)
  return (tostring(url):gsub('index%.html$', ''):gsub('/+$', '')):lower()
end

-- Rows of one group in data/writing.yml. The Persian blog is read from its
-- feed when there is one (data/live.json): every post, newest first; the
-- entries in the file add the English gloss or hide a post.
local function writing_rows(data, group)
  local rows = {}
  local entries = list(data[group])
  local live = load_json('data/live.json')
  local feed = group == 'blog_fa' and live and live.blog
  if feed and #feed > 0 then
    local known = {}
    for _, w in ipairs(entries) do known[post_key(text(w.url))] = w end
    for _, post in ipairs(feed) do
      local w = known[post_key(post.url)]
      if not (w and w.hide == true) then
        rows[#rows + 1] = {
          url = tostring(post.url), date = esc(iso_month(post.date)),
          fa = esc(tostring(post.title)), en = w and present(w.title_en) and html(w.title_en) or nil,
        }
      end
    end
  else
    for _, w in ipairs(entries) do
      if not (w.hide == true or w.pending == true) then
        rows[#rows + 1] = {
          url = text(w.url), date = html(w.date), fa = html(w.title_fa),
          en = present(w.title_en) and html(w.title_en) or nil,
        }
      end
    end
  end
  return rows
end

components['x-writing'] = function(div)
  local data = load_yaml('data/writing.yml')
  local group = div.attributes.group or 'engare'
  if not (data and data[group]) then return {} end
  local limit = tonumber(div.attributes.limit)
  local out = { '<ul class="mirror" role="list">' }
  for i, row in ipairs(writing_rows(data, group)) do
    if limit and i > limit then break end
    out[#out + 1] = '<li><a class="mirror-row' .. (row.en and '' or ' is-solo') .. '" href="' .. esc(row.url) .. '">' ..
      '<span class="mirror-date">' .. row.date .. '</span>' ..
      (row.en and ('<span class="mirror-en">' .. row.en .. '</span>') or '') ..
      '<span class="mirror-fa" lang="fa" dir="rtl">' .. row.fa .. '</span></a></li>'
  end
  out[#out + 1] = '</ul>'
  return raw_html(out)
end

-- -------------------------------------------------------------------- CV ----

local ICONS = { phone = 'telephone', envelope = 'envelope', linkedin = 'linkedin', home = 'globe2', github = 'github' }

local function sidebar_section(cv, name)
  for _, s in ipairs(list(cv.sidebar and cv.sidebar.sections)) do
    if text(s.name) == name then return s end
  end
end

components['x-cv-head'] = function(_, meta)
  local cv = load_yaml(CV_DATA)
  if not cv then return {} end
  local job = text(meta.jobtitle):gsub('%s*|%s*', ' · ')
  local out = {
    '<header class="cv-head">',
    '<div class="cv-id">',
    '<h1 class="cv-name">' .. html(meta.author) .. '</h1>',
    '<p class="cv-job">' .. esc(job) .. '</p>',
    '<ul class="cv-contact" role="list">',
  }
  local contact = sidebar_section(cv, 'Contact')
  for _, item in ipairs(list(contact and contact.items)) do
    local address = mail_address(item)
    if address then
      -- No address in the page source: the link leads to the PDF until
      -- filters/site.js has seen a person at the page and fills it in.
      out[#out + 1] = '<li><a class="cv-mail" href="cv.pdf" data-mail="' .. scramble(address) .. '">' ..
        '<i class="bi bi-envelope" aria-hidden="true"></i><span data-mail-text>Email: see the PDF</span></a></li>'
    elseif not (item.web == false) then
      local icon = '<i class="bi bi-' .. (ICONS[text(item.icon)] or 'dot') .. '" aria-hidden="true"></i>'
      local label = html(item.text)
      if present(item.href) then
        label = '<a href="' .. esc(text(item.href)) .. '">' .. icon .. label .. '</a>'
      else
        label = icon .. label
      end
      out[#out + 1] = '<li>' .. label .. '</li>'
    end
  end
  for _, b in ipairs(list(cv.sidebar and cv.sidebar.bullets)) do
    out[#out + 1] = '<li class="cv-fact">' .. html(b) .. '</li>'
  end
  out[#out + 1] = '</ul>'
  out[#out + 1] = '</div>'
  out[#out + 1] = '<div class="cv-actions">'
  out[#out + 1] = '<a class="btn-solid" href="cv.pdf">Download PDF</a>'
  out[#out + 1] = '<button type="button" class="btn-line" data-print>Print this view</button>'
  if present(cv.updated) then
    out[#out + 1] = '<p class="cv-updated">Updated ' .. html(cv.updated) .. '</p>'
  end
  out[#out + 1] = '</div>'
  out[#out + 1] = '</header>'
  return raw_html(out)
end

local FOCUS = {
  { 'all', 'Everything' },
  { 'analysis', 'Data analysis' },
  { 'teaching', 'Teaching' },
  { 'publishing', 'Publishing' },
  { 'research', 'Research' },
}

components['x-cv-focus'] = function()
  local out = { '<div class="cv-focus" role="group" aria-label="Focus of the CV">', '<span class="cv-focus-label">Show</span>' }
  for i, f in ipairs(FOCUS) do
    out[#out + 1] = '<button type="button" class="chip" data-focus="' .. f[1] .. '" aria-pressed="' ..
      (i == 1 and 'true' or 'false') .. '">' .. f[2] .. '</button>'
  end
  out[#out + 1] = '<span class="cv-focus-count" data-focus-count aria-live="polite"></span>'
  out[#out + 1] = '</div>'
  return raw_html(out)
end

components['x-cv-timeline'] = function()
  local cv = load_yaml(CV_DATA)
  if not cv then return {} end
  local rows = {}
  for _, section in ipairs({ 'experience', 'education' }) do
    for i, e in ipairs(list(cv[section])) do
      if present(e.from) then
        rows[#rows + 1] = {
          from = year_fraction(e.from), to = year_fraction(e.to), ongoing = text(e.to) == 'present',
          label = html(e.role), org = html(list(e.org)[#list(e.org)]), dates = text(e.dates),
          tags = tags_of(e), target = 'cv-' .. section .. '-' .. i, order = #rows,
        }
      end
    end
  end
  if #rows == 0 then return {} end
  table.sort(rows, function(a, b)
    if a.from ~= b.from then return a.from > b.from end
    return a.order < b.order
  end)

  local start, finish = math.huge, tonumber(os.date('%Y')) + 1
  for _, r in ipairs(rows) do start = math.min(start, math.floor(r.from)) end
  local span = finish - start
  local function pct(x) return string.format('%.2f', (x - start) / span * 100) end

  local out = {
    '<div class="tl" data-timeline style="--tl-step:' .. string.format('%.3f', 2 / span * 100) .. '%">',
    '<div class="tl-axis" aria-hidden="true">',
  }
  for y = start, finish - 1, 2 do
    out[#out + 1] = '<span style="left:' .. pct(y) .. '%">' .. y .. '</span>'
  end
  out[#out + 1] = '</div>'
  out[#out + 1] = '<ol class="tl-rows" role="list">'
  for _, r in ipairs(rows) do
    local to = math.min(r.to, finish)
    out[#out + 1] = '<li class="tl-row" data-tags="' .. esc(table.concat(r.tags, ' ')) .. '" data-target="' .. r.target .. '">' ..
      '<a class="tl-label" href="#' .. r.target .. '"><span class="tl-role">' .. r.label .. '</span> <span class="tl-org">' .. r.org .. '</span></a>' ..
      '<span class="tl-track"><span class="tl-bar tl-' .. esc(r.tags[1] or 'work') .. (r.ongoing and ' tl-ongoing' or '') ..
      '" style="left:' .. pct(r.from) .. '%;width:' .. string.format('%.2f', (to - r.from) / span * 100) ..
      '%" title="' .. esc(r.dates) .. '"></span></span></li>'
  end
  out[#out + 1] = '</ol>'
  out[#out + 1] = '</div>'
  return raw_html(out)
end

local function events_html(section, items)
  local out = { '<ol class="cv-list" role="list">' }
  for i, e in ipairs(items) do
    local role = html(e.role)
    local more = ''
    if section == 'training' and present(e.url) then
      more = '<a class="cv-more" href="' .. esc(text(e.url)) .. '">Details</a>'
    end
    local details = ''
    if e.details ~= nil then
      if ptype(e.details) == 'List' then
        local li = {}
        for _, d in ipairs(e.details) do li[#li + 1] = '<li>' .. html(d) .. '</li>' end
        details = '<ul class="cv-details">' .. table.concat(li, '') .. '</ul>'
      else
        details = '<p class="cv-details">' .. html(e.details) .. '</p>'
      end
    end
    out[#out + 1] = table.concat({
      '<li class="cv-item" id="cv-' .. section .. '-' .. i .. '" data-tags="' .. esc(table.concat(tags_of(e), ' ')) .. '">',
      '<div class="cv-item-head"><h3 class="cv-role">' .. role .. '</h3>' ..
        (present(e.dates) and ('<span class="cv-dates">' .. html(e.dates) .. '</span>') or '') .. '</div>',
      '<p class="cv-org">' .. org_html(section == 'training' and { org = e.org } or e) .. more .. '</p>',
      details,
      '</li>',
    }, '\n')
  end
  out[#out + 1] = '</ol>'
  return raw_html(out)
end

-- Same markup the R helper used to print: \cvevent{when}{what}{where}{details}
local function events_latex(items)
  local out = {}
  for _, e in ipairs(items) do
    local where = {}
    for _, o in ipairs(list(e.org)) do where[#where + 1] = tex(o) end
    local details = ''
    if e.details ~= nil then
      if ptype(e.details) == 'List' then
        local li = {}
        for _, d in ipairs(e.details) do li[#li + 1] = '  \\item ' .. tex(d) end
        details = '\\begin{itemize}[itemsep=1pt, parsep=0pt, topsep=2pt, leftmargin=1.2em]\n' ..
          table.concat(li, '\n') .. '\n\\end{itemize}'
      else
        details = tex(e.details)
      end
    end
    local rest = '{' .. tex(e.role) .. '}{' .. table.concat(where, ' \\newline ') .. '}{' .. details .. '}'
    if present(e.dates) then
      out[#out + 1] = '\\cvevent{' .. tex(e.dates) .. '}' .. rest
    else
      -- no date: the template's entry without the date box
      out[#out + 1] = '\\cvproj' .. rest
    end
  end
  return pandoc.RawBlock('latex', table.concat(out, '\n\n\n'))
end

-- In the PDF a section heading must not be the last thing on a page. Before
-- each heading this checks the room left and starts a new page when there is
-- less than 5.5 cm (what \Needspace from the LaTeX needspace package does).
local KEEP_WITH_NEXT = '\\par\\penalty-100\\ifdim\\dimexpr\\pagegoal-\\pagetotal\\relax<5.5cm\\vfil\\break\\fi'

-- A heading is still a Header here, or already the \cvsection command when
-- the template's own filter has run first.
local function is_section_heading(block)
  if block.t == 'Header' then return true end
  if (block.t == 'Plain' or block.t == 'Para') and #block.content > 0 then
    local first = block.content[1]
    return first.t == 'RawInline' and first.text:match('^\\cvsection') ~= nil
  end
  return false
end

local function keep_headings_with_next(doc)
  return doc:walk({
    Blocks = function(blocks)
      local out, changed = pandoc.Blocks({}), false
      for _, block in ipairs(blocks) do
        if is_section_heading(block) then
          out:insert(pandoc.RawBlock('latex', KEEP_WITH_NEXT))
          changed = true
        end
        out:insert(block)
      end
      if changed then return out end
    end,
  })
end

components['x-cv-events'] = function(div)
  local cv = load_yaml(CV_DATA)
  local section = div.attributes.section
  if not (cv and section and cv[section]) then return {} end
  local items = list(cv[section])
  if IS_LATEX then return events_latex(items) end
  return events_html(section, items)
end

components['x-cv-certs'] = function()
  local cv = load_yaml(CV_DATA)
  if not (cv and cv.certifications) then return {} end
  local items = list(cv.certifications)
  if IS_LATEX then
    local out = { '\\begin{itemize}' }
    for _, c in ipairs(items) do
      local line = '  \\item ' .. tex(c.name) .. ' | ' .. tex(c.issuer) .. ' | ' .. tex(c.date)
      if present(c.url) then
        line = line .. ' | ' .. tex(pandoc.Inlines({ pandoc.Link({ pandoc.Str('link') }, text(c.url)) }))
      end
      out[#out + 1] = line
    end
    out[#out + 1] = '\\end{itemize}'
    return pandoc.RawBlock('latex', table.concat(out, '\n'))
  end
  local out = { '<ul class="cv-certs" role="list">' }
  for _, c in ipairs(items) do
    local name = html(c.name)
    if present(c.url) then name = '<a href="' .. esc(text(c.url)) .. '">' .. name .. '</a>' end
    out[#out + 1] = '<li class="cv-cert"><span class="cv-cert-name">' .. name ..
      '</span><span class="cv-cert-meta">' .. html(c.issuer) .. ' · ' .. html(c.date) .. '</span></li>'
  end
  out[#out + 1] = '</ul>'
  return raw_html(out)
end

components['x-cv-aside'] = function()
  local cv = load_yaml(CV_DATA)
  if not cv then return {} end
  local out = { '<div class="cv-aside-inner">' }
  for _, s in ipairs(list(cv.sidebar and cv.sidebar.sections)) do
    local name = text(s.name)
    if name ~= 'Contact' then
      out[#out + 1] = '<section class="cv-side"><h3>' .. esc(name == 'Language' and 'Languages' or name) .. '</h3>'
      local groups, order = {}, {}
      for _, item in ipairs(list(s.items)) do
        local label, group = item, ''
        if ptype(item) == 'table' then
          label, group = item.text, text(item.group)
        end
        if not groups[group] then
          groups[group] = {}
          order[#order + 1] = group
        end
        table.insert(groups[group], '<li>' .. html(label) .. '</li>')
      end
      for _, g in ipairs(order) do
        if g ~= '' then out[#out + 1] = '<h4>' .. esc(g) .. '</h4>' end
        out[#out + 1] = '<ul class="cv-tags" role="list">' .. table.concat(groups[g], '') .. '</ul>'
      end
      out[#out + 1] = '</section>'
    end
  end
  out[#out + 1] = '</div>'
  return raw_html(out)
end

-- Components that only exist on the web page.
local HTML_ONLY = {
  ['x-now'] = true, ['x-usd'] = true, ['x-work'] = true, ['x-repos'] = true, ['x-teaching'] = true,
  ['x-writing'] = true,
  ['x-cv-head'] = true, ['x-cv-focus'] = true, ['x-cv-timeline'] = true, ['x-cv-aside'] = true,
}

-- ------------------------------------------------------------------ main ----

function Pandoc(doc)
  local used = false

  doc = doc:walk({
    Div = function(div)
      for _, class in ipairs(div.classes) do
        local build = components[class]
        if build then
          if HTML_ONLY[class] and not IS_HTML then return {} end
          if not (IS_HTML or IS_LATEX) then return {} end
          used = true
          return build(div, doc.meta)
        end
      end
    end,
  })

  -- The PDF template reads the sidebar and the "updated" date from metadata.
  if IS_LATEX and doc.meta['cv-data'] then
    local cv = load_yaml(text(doc.meta['cv-data']))
    if cv then
      -- the PDF carries the email address in full
      for _, section in ipairs(list(cv.sidebar and cv.sidebar.sections)) do
        for _, item in ipairs(list(section.items)) do
          local address = mail_address(item)
          if address then
            item.text = pandoc.MetaInlines({ pandoc.Str(address) })
            item.href = pandoc.MetaInlines({ pandoc.Str('mailto:' .. address) })
          end
        end
      end
      doc.meta.sidebar = cv.sidebar
      doc.meta['cv-updated'] = cv.updated
    end
    doc = keep_headings_with_next(doc)
  end

  if used and IS_HTML and quarto and quarto.doc and quarto.doc.add_html_dependency then
    quarto.doc.add_html_dependency({
      name = 'site-components',
      version = '1.0.0',
      scripts = { { name = 'site.js', path = 'site.js', afterBody = true } },
    })
  end

  return doc
end
