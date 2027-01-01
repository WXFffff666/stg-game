from pathlib import Path
import json
from PIL import Image,ImageDraw
p=Path('public'); stem='stg-mark-v6.0.2'
# Original reduced Vanguard silhouette from the orbital-hangar design. No font glyphs.
colors={'bg':'#102437','border':'#33566a','ring':'#31576a','body':'#deedea','side':'#7195a6','core':'#163b50','mint':'#9ce9dc','amber':'#ffe0a0'}
shapes=[('polygon','mint',[(25,44),(28,58),(31,46),(33,46),(36,58),(39,44)]),('polygon','body',[(32,8),(40,25),(40,30),(53,40),(57,46),(43,44),(37,39),(36,47),(28,47),(27,39),(21,44),(7,46),(11,40),(24,30),(24,25)]),('polygon','side',[(24,30),(11,40),(10,44),(25,39),(28,34)]),('polygon','side',[(40,30),(53,40),(54,44),(39,39),(36,34)]),('polygon','core',[(32,15),(37,27),(32,33),(27,27)]),('polygon','mint',[(32,18),(34.5,26),(32,29),(29.5,26)]),('polygon','amber',[(14,41),(17,39),(20,40),(17,43)]),('polygon','amber',[(50,41),(47,39),(44,40),(47,43)])]
svg=f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Star Domain Vanguard">
<rect x="1" y="1" width="62" height="62" rx="14" fill="{colors['bg']}" stroke="{colors['border']}" stroke-width="2"/>
<circle cx="32" cy="32" r="24" fill="none" stroke="{colors['ring']}" stroke-width="1.5"/>
'''+''.join(f'<polygon fill="{colors[c]}" points="'+ ' '.join(f'{x},{y}' for x,y in pts)+'"/>\n' for _,c,pts in shapes)+'</svg>\n'
(p/(stem+'.svg')).write_text(svg,encoding='utf-8');(p/'icon.svg').write_text(svg,encoding='utf-8')
# Render vector-equivalent polygons at 4x then reduce with Lanczos for crisp small icons.
def render(size, maskable=False):
 S=size*4; scale=S/64; im=Image.new('RGBA',(S,S),(0,0,0,0));d=ImageDraw.Draw(im)
 if maskable:
  d.rectangle((0,0,S,S),fill=colors['bg']); origin=32; factor=.78
 else:
  d.rounded_rectangle((scale,scale,S-scale,S-scale),radius=14*scale,fill=colors['bg'],outline=colors['border'],width=max(1,round(2*scale))); origin=32; factor=1
 def coords(x,y): return ((origin+(x-origin)*factor)*scale,(origin+(y-origin)*factor)*scale)
 d.ellipse((*coords(8,8),*coords(56,56)),outline=colors['ring'],width=max(1,round(1.5*scale*factor)))
 for _,c,pts in shapes:d.polygon([coords(*point) for point in pts],fill=colors[c])
 return im.resize((size,size),Image.Resampling.LANCZOS)
for size in (32,180,192,512):
 im=render(size);im.save(p/f'{stem}-{size}.png',optimize=True)
 if size in (192,512):im.save(p/f'icon-{size}.png',optimize=True)
mask=render(512,True);mask.save(p/f'{stem}-maskable-512.png',optimize=True);mask.save(p/'icon-maskable-512.png',optimize=True)
im=render(256); im.save(p/f'{stem}.ico',sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)]);(p/'favicon.ico').write_bytes((p/f'{stem}.ico').read_bytes())
manifest=json.loads((p/'manifest.json').read_text(encoding='utf-8'));manifest['id']='./';manifest['theme_color']='#102437';manifest['background_color']='#102437';manifest['icons']=[{'src':f'./{stem}.svg','sizes':'any','type':'image/svg+xml','purpose':'any'},*({'src':f'./{stem}-{n}.png','sizes':f'{n}x{n}','type':'image/png','purpose':'any'} for n in (192,512)),{'src':f'./{stem}-maskable-512.png','sizes':'512x512','type':'image/png','purpose':'maskable'}]
for f in ('manifest.json','manifest-v6.0.2.json'):(p/f).write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
