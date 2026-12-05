--[[
pixel.lua: the pixel landscape at the top of the home page

    ::: {.x-scene}
    :::

The filter replaces this div with the frame of the landscape and attaches
filters/pixel.js, which draws the picture in it. The landscape is decoration:
it says nothing, so assistive technology skips it. For a page that runs no
script the frame holds a plain outline of the hill.

The outline is the list HILL below. Styling: styles/home.scss.
]]

-- Outline of the hill from left to right, in equal steps. Each number is a
-- height in percent: 0 is the foot of the hill, 100 its top.
local HILL = {
  4, 6, 10, 15, 19, 22, 23, 22, 20, 19, 20,
  24, 29, 34, 38, 41, 43, 44, 44, 43, 42, 43,
  47, 53, 60, 67, 73, 78, 83, 88, 93, 97, 100,
}

local function scene()
  -- The same outline as a path, for the page without the script. The hill
  -- takes the band from 12 to 78 on a scale of 0 to 100, like the drawing.
  local path = { 'M0,100' }
  for i, height in ipairs(HILL) do
    path[#path + 1] = 'V' .. (100 - (12 + math.floor(66 * height / 100 + 0.5))) .. 'H' .. i
  end
  path[#path + 1] = 'V100Z'

  return pandoc.RawBlock('html', table.concat({
    '<div class="scene" data-scene data-hill="' .. table.concat(HILL, ',') .. '" aria-hidden="true">',
    '<div class="scene-frame">',
    '<svg class="scene-still" viewBox="0 0 ' .. #HILL .. ' 100" preserveAspectRatio="none" focusable="false">' ..
      '<path d="' .. table.concat(path) .. '"/></svg>',
    '<canvas class="scene-art"></canvas>',
    '</div>',
    '</div>',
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
