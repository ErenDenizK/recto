"""
Static cuts of the sample's three variable faces, kept to the letters a person may type (Turkish
included). Run by hand, once; the build reads only the .ttf files beside this one.

    python3 tools/fixtures/errata/fonts/cut.py <folder of the variable fonts> <this folder>

The variable fonts: github.com/google/fonts, ofl/newsreader and ofl/funnelsans. Needs fontTools.
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
N,OUT=sys.argv[1:3]
chars=''.join(map(chr,range(32,127)))+''.join(map(chr,[*range(0xc0,0x100),0xa3,0xa7,0xab,0xb0,0xb7,0xbb,0xbd]))+'ğĞıİşŞœŒłŁ’‘“”‚„–—…•†‡′″−×→€₺ā'
R='Newsreader%5Bopsz,wght%5D.ttf';I='Newsreader-Italic%5Bopsz,wght%5D.ttf';F='FunnelSans%5Bwght%5D.ttf'
cuts=[('Text-Regular',R,dict(opsz=10,wght=410)),('Text-Italic',I,dict(opsz=10,wght=410)),('Text-Bold',R,dict(opsz=10,wght=680)),
('Display-Regular',R,dict(opsz=72,wght=400)),('Display-Italic',I,dict(opsz=72,wght=380)),('Sans-Regular',F,dict(wght=400)),('Sans-Bold',F,dict(wght=620))]
for name,src,loc in cuts:
    f=TTFont(f'{N}/{src}',recalcTimestamp=False)
    f=instancer.instantiateVariableFont(f,loc)
    o=subset.Options();o.layout_features=['kern','tnum','lnum','onum','pnum'];o.hinting=False;o.name_IDs=[0,1,2,3,4,5,6,13,14];o.notdef_outline=True
    s=subset.Subsetter(o);s.populate(text=chars);s.subset(f)
    fam=('Newsreader' if 'News' in src else 'Funnel Sans')
    for r in list(f['name'].names):
        if r.nameID==6:r.string=(fam.replace(' ','')+'-'+name.replace('-',''))
        if r.nameID==4:r.string=fam+' '+name.replace('-',' ')
        if r.nameID==1:r.string=fam+' '+name.split('-')[0]
        if r.nameID==2:r.string=name.split('-')[1]
    f.save(f'{OUT}/{name}.ttf')
    print(name,len(open(f'{OUT}/{name}.ttf','rb').read()),len(f.getGlyphOrder()))
