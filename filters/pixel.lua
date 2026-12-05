--[[
pixel.lua: the pixel landscape at the top of the home page

    ::: {.x-scene}
    :::

The filter replaces this div with the frame of the landscape. The hill in it
is a chart: the price of one US dollar in rials, month by month (data/live.json,
written by scripts/refresh-data.ts). filters/pixel.js draws the picture; the
frame carries the numbers, and a plain outline of the hill for a page that
runs no script. Without the data file the landscape is decoration and says
nothing about the dollar.

Styling: styles/home.scss. The link in the caption goes to the element with
the id "dollar" (the chart on the home page).
]]

local MONTHS = { 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' }

local function project_dir()
  if quarto and quarto.project and quarto.project.directory then
    return quarto.project.directory
  end
  return os.getenv('QUARTO_PROJECT_DIR') or '.'
end

-- 198109 -> "Sep 1981"
local function month_label(key)
  return MONTHS[key % 100] .. ' ' .. math.floor(key / 100)
end

local function next_month(key)
  if key % 100 == 12 then return (math.floor(key / 100) + 1) * 100 + 1 end
  return key + 1
end

local function commas(n)
  local s = string.format('%d', n)
  local out = s:reverse():gsub('(%d%d%d)', '%1,'):reverse()
  return (out:gsub('^,', ''))
end

-- The monthly series as a plain list, one entry for every month from the
-- first to the last. A month without a rate becomes 0.
local function monthly_rates()
  local f = io.open(project_dir() .. '/data/live.json', 'r')
  if not f then return nil end
  local text = f:read('a')
  f:close()
  local ok, live = pcall(pandoc.json.decode, text, false)
  local monthly = ok and type(live) == 'table' and type(live.usd) == 'table' and live.usd.monthly
  if type(monthly) ~= 'table' or #monthly < 24 then return nil end

  local first = math.floor(tonumber(monthly[1][1]) or 0)
  if first < 190001 then return nil end
  local values, key = {}, first
  for _, pair in ipairs(monthly) do
    local month, value = math.floor(tonumber(pair[1]) or 0), tonumber(pair[2]) or 0
    if month < key then return nil end
    while key < month do
      values[#values + 1] = 0
      key = next_month(key)
    end
    values[#values + 1] = value > 0 and math.floor(value + 0.5) or 0
    key = next_month(key)
  end
  return first, values
end

-- Outline of the hill for a page without the script: one step for every four
-- months on a 0 to 100 scale, between 12 and 78 like the drawing.
local function outline(values)
  local low, high
  for _, v in ipairs(values) do
    if v > 0 then
      low = math.min(low or v, v)
      high = math.max(high or v, v)
    end
  end
  local span = math.log(high) - math.log(low)
  if span <= 0 then span = 1 end
  local steps, path, level = math.ceil(#values / 4), { 'M0,100' }, low
  for i = 1, steps do
    local v = values[math.min(#values, i * 4)]
    if v > 0 then level = v end
    local top = 100 - (12 + math.floor(66 * (math.log(level) - math.log(low)) / span + 0.5))
    path[#path + 1] = 'V' .. top .. 'H' .. i
  end
  path[#path + 1] = 'V100Z'
  return '<svg class="scene-still" viewBox="0 0 ' .. steps .. ' 100" preserveAspectRatio="none" ' ..
    'aria-hidden="true" focusable="false"><path d="' .. table.concat(path) .. '"/></svg>'
end

local function scene()
  local first, values = monthly_rates()
  if not first then
    return pandoc.RawBlock('html', table.concat({
      '<figure class="scene" data-scene>',
      '<div class="scene-frame"><div class="scene-view" data-scene-view>' ..
        '<canvas class="scene-art" aria-hidden="true"></canvas></div></div>',
      '</figure>',
    }, '\n'))
  end

  local last, latest, key = first, values[1], first
  for _, v in ipairs(values) do
    if v > 0 then last, latest = key, v end
    key = next_month(key)
  end
  local list = {}
  for i, v in ipairs(values) do list[i] = string.format('%d', v) end
  local reading = month_label(last) .. ': ' .. commas(latest) .. ' rials for one US dollar'

  return pandoc.RawBlock('html', table.concat({
    '<figure class="scene" data-scene>',
    '<div class="scene-frame">',
    '<div class="scene-view" data-scene-view role="slider" tabindex="0" aria-label="Month on the hill" ' ..
      'aria-valuemin="0" aria-valuemax="' .. (#values - 1) .. '" aria-valuenow="' .. (#values - 1) ..
      '" aria-valuetext="' .. reading .. '" aria-describedby="scene-note">',
    outline(values),
    '<canvas class="scene-art" aria-hidden="true"></canvas>',
    '</div>',
    '<p class="scene-hud" aria-hidden="true"><span class="scene-hud-label">One US dollar</span>' ..
      '<span class="scene-hud-value"><b data-scene-value>' .. commas(latest) .. '</b> rials</span>' ..
      '<span class="scene-hud-when" data-scene-when>' .. month_label(last) .. '</span></p>',
    '</div>',
    '<figcaption class="scene-note" id="scene-note">The hill is a chart: the price of one US dollar in rials, ' ..
      month_label(first) .. ' to ' .. month_label(last) .. ', on a log scale. Move across it to read a month. ' ..
      '<a href="#dollar" class="no-external">The full chart</a></figcaption>',
    '<script type="application/json" data-scene-json>{"first":' .. first .. ',"values":[' ..
      table.concat(list, ',') .. ']}</script>',
    '</figure>',
  }, '\n'))
end

function Pandoc(doc)
  local used = false
  local is_html = FORMAT:match('html') ~= nil

  doc = doc:walk({
    Div = function(div)
      if div.classes:includes('x-scene') then
        if not is_html then return {} end
        used = true
        return scene()
      end
    end,
  })

  if used and quarto and quarto.doc and quarto.doc.add_html_dependency then
    quarto.doc.add_html_dependency({
      name = 'pixel-art',
      version = '1.0.0',
      scripts = { { name = 'pixel.js', path = 'pixel.js', afterBody = true } },
    })
  end

  return doc
end
