import type { Bytes, Meta } from '../../core/types.ts';

const latin = new TextDecoder('latin1'), kept = new WeakMap<Bytes, string>();
const T = (b: Bytes) => { let s = kept.get(b); if (s === undefined) kept.set(b, s = latin.decode(b.subarray(0, 65536))); return s; };
const top = (b: Bytes, n = 3000) => T(b).slice(0, n), is = (n: string, r: RegExp) => r.test(n.toLowerCase());
const xml = (t: RegExp) => (b: Bytes) => { const h = top(b); return h.includes('<VTKFile') && t.test(h); };
const hdf = (b: Bytes) => b[0] === 0x89 && b[1] === 0x48 && b[2] === 0x44 && b[3] === 0x46, cdf = (b: Bytes) => b[0] === 0x43 && b[1] === 0x44 && b[2] === 0x46;
/** Lines that say something, the first few. */
const rows = (b: Bytes, k: number, c = /^[#%!$]/) => top(b, 6000).split(/\r?\n/, 60).map(l => l.trim()).filter(l => l && !c.test(l)).slice(0, k);
const ints = (l = '', n: number) => { const w = l.split(/\s+/); return w.length >= n && w.slice(0, n).every(x => /^\d+$/.test(x)); }, reals = (l = '', n: number) => { const w = l.split(/\s+/); return w.length >= n && w.slice(0, n).every(x => /^[-+]?(\d|\.\d)[\d.eEdD+-]*$/.test(x)); };
const m = (id: string, name: string, ext: string[], sniff?: Meta['sniff'], more: Partial<Meta> = {}): Meta => ({ id, name, ext, group: 'science', ...(sniff ? { sniff } : {}), ...more });

export default [
  m('vtk', 'VTK data', ['vtk'], b => /^# *vtk DataFile/i.test(top(b, 40))),
  m('vtu', 'VTK mesh', ['vtu'], xml(/type="UnstructuredGrid"/)), m('vtp', 'VTK surface', ['vtp'], xml(/type="PolyData"/)), m('vti', 'VTK image data', ['vti'], xml(/type="ImageData"/)), m('vts', 'VTK curved grid', ['vts'], xml(/type="StructuredGrid"/)), m('vtr', 'VTK straight grid', ['vtr'], xml(/type="RectilinearGrid"/)),
  m('vtm', 'VTK assembly', ['vtm', 'vtmb', 'vtpc', 'vthb'], xml(/type="(vtkMultiBlock|vtkMultiPiece|vtkPartitioned|vtkHierarchical|vtkOverlapping)/)), m('pvtu', 'VTK mesh in pieces', ['pvtu', 'pvtp', 'pvts', 'pvtr', 'pvti'], xml(/type="P(UnstructuredGrid|PolyData|StructuredGrid|RectilinearGrid|ImageData)"/)), m('pvd', 'ParaView collection', ['pvd'], xml(/type="Collection"/)),
  m('vtkhdf', 'VTK HDF data', ['vtkhdf'], (b, n) => hdf(b) && (T(b).includes('VTKHDF') || is(n, /\.vtkhdf$/))),
  m('gmsh', 'Gmsh mesh', ['msh', 'msh2', 'msh4'], b => /^\s*\$(MeshFormat|NOD|Comments|PhysicalNames)\s/.test(top(b, 200))),
  m('gmsh-pos', 'Gmsh result', ['pos'], b => /^\s*(\/[/*].*\s*)?View\s*"[^"\n]*"\s*\{/.test(top(b, 600))),
  m('fluent-msh', 'Fluent mesh', ['msh', 'cas'], b => /^\s*\(\s*[0-2]\s/.test(top(b, 40)) && /\(\s*(10|2010|3010|12)\s*\(\s*0\s/.test(T(b))),
  m('abaqus', 'Abaqus model', ['inp'], b => { const h = T(b); return !/^\*KEYWORD/im.test(h) && /^\*(ELEMENT\s*,\s*TYPE|HEADING|PART\s*,\s*NAME|NODE\s*(,\s*(NSET|SYSTEM|INPUT).*)?$)/im.test(h) && /^\*(NODE|ELEMENT|PART|INCLUDE)\b/im.test(h); }),
  m('nastran', 'Nastran model', ['bdf', 'nas', 'fem', 'dat', 'nastran', 'blk'], b => /^(GRID\*? *[ ,]\s*\d+|C(QUAD4|TRIA3|TETRA|HEXA|PENTA|BAR|ROD|BEAM)\*? *[ ,]\s*\d+|BEGIN\s+BULK\s*$)/m.test(T(b))),
  m('ansys-cdb', 'Ansys mesh', ['cdb', 'dat', 'inp'], b => /^(NBLOCK|EBLOCK),/im.test(T(b))),
  m('ls-dyna', 'LS-DYNA model', ['k', 'key', 'dyn', 'dyna', 'inc'], b => /^\*(KEYWORD|ELEMENT_(SOLID|SHELL|BEAM)|SECTION_(SOLID|SHELL))/im.test(T(b)) && /^\*\w+/m.test(top(b, 8000))),
  m('radioss', 'Radioss model', ['rad'], b => /^#RADIOSS STARTER/im.test(top(b, 400)) || /^\/BEGIN\s*$/m.test(top(b, 4000)) && /^\/(NODE|TITLE)/m.test(T(b))),
  m('unv', 'I-deas universal file', ['unv', 'uff'], b => /^\s*-1\s*\r?\n\s*(15|55|58|58b|151|164|781|2400|2411|2412|2414|2420)\s/.test(top(b, 200))),
  m('su2', 'SU2 mesh', ['su2'], b => /^\s*(NDIME|NZONE)\s*=\s*\d/m.test(top(b)) && /^\s*(NELEM|NPOIN|NZONE|IZONE)\s*=/m.test(T(b))),
  m('med', 'MED mesh', ['med', 'rmed', 'mmed'], (b, n) => hdf(b) && (T(b).includes('ENS_MAA') || is(n, /\.[rm]?med$/))),
  m('cgns', 'CGNS flow data', ['cgns'], (b, n) => hdf(b) && (/CGNSBase_t|CGNSLibraryVersion/.test(T(b)) || is(n, /\.cgns$/)) || top(b, 40).includes('ADF Database')),
  m('exodus', 'Exodus mesh', ['exo', 'e', 'ex2', 'exii', 'gen', 'g'], b => (cdf(b) || hdf(b)) && /num_el_blk|num_nod_per_el|eb_prop1/.test(T(b))),
  m('moab', 'MOAB mesh', ['h5m'], (b, n) => hdf(b) && (is(n, /\.h5m$/) || /tstt/.test(T(b)))),
  m('xdmf', 'XDMF data', ['xdmf', 'xmf', 'xdmf2', 'xdmf3'], b => /<Xdmf[\s>]/.test(top(b))),
  m('tetgen', 'TetGen mesh', ['node', 'ele', 'face'], (b, n) => { const [r] = rows(b, 1); return is(n, /\.node$/) ? /^\d+\s+[23]\s+\d+\s+[01]\s*$/.test(r) : is(n, /\.ele$/) ? /^\d+\s+(3|4|6|10)\s+\d+\s*$/.test(r) : is(n, /\.face$/) && /^\d+\s+[01]\s*$/.test(r); }),
  m('tetgen-poly', 'TetGen outline', ['poly', 'smesh'], (b, n) => is(n, /\.(poly|smesh)$/) && /^\d+\s+[23]\s+\d+(\s+[01])?\s*(#.*)?$/.test(rows(b, 1)[0] ?? '')),
  m('medit', 'Medit mesh', ['mesh', 'meshb'], (b, n) => /^\s*(#[^\n]*\n\s*)*MeshVersionFormatted\s+\d/.test(top(b)) || is(n, /\.meshb?$/) && b[0] + b[1] + b[2] + b[3] === 1 && b[4] + b[5] + b[6] + b[7] <= 4 && b[4] + b[7] > 0),
  m('mfem', 'MFEM mesh', ['mesh', 'mfem'], b => /^MFEM (NC |INLINE )?(NURBS )?mesh v\d/.test(top(b, 60))),
  m('netgen', 'Netgen mesh', ['vol'], b => /^\s*(#[^\n]*\n\s*)*mesh3d\s/.test(top(b))),
  m('freefem', 'FreeFEM mesh', ['msh', 'amdba'], (b, n) => { const r = rows(b, 2); return is(n, /\.msh$/) && /^\d+\s+\d+\s+\d+$/.test(r[0] ?? '') && reals(r[1], 3) && r[1].split(/\s+/).length === 3; }),
  m('elmer', 'Elmer mesh', [], undefined, { names: ['mesh.header', 'mesh.nodes', 'mesh.elements', 'mesh.boundary', 'mesh.names'] }),
  m('comsol', 'COMSOL mesh', ['mphtxt'], b => /^# (Created by COMSOL|Major & minor version)/m.test(top(b)) && /# Major & minor version/.test(T(b))),
  m('flac3d', 'FLAC3D grid', ['f3grid', 'flac3d'], b => /^\*\s*(FLAC3D grid|GRIDPOINTS)/im.test(top(b)) || /^G\s+\d+(\s+[-+\d.eE]+){3}\s*$/m.test(top(b)) && /^(\*|G\s)/.test(top(b, 10))),
  m('dolfin', 'FEniCS mesh', ['xml'], b => /<dolfin[\s>][\s\S]{0,400}<mesh\s/.test(top(b))),
  m('ugrid', 'UGRID mesh', ['ugrid'], undefined),
  m('avs-ucd', 'AVS cell data', ['inp', 'ucd', 'avs'], (b, n) => { const r = rows(b, 2); return is(n, /\.(inp|ucd|avs)$/) && ints(r[0], 5) && r[0].split(/\s+/).length === 5 && reals(r[1], 4) && r[1].split(/\s+/).length === 4; }),
  m('gambit', 'Gambit mesh', ['neu'], b => /GAMBIT NEUTRAL FILE/.test(top(b, 400))),
  m('patran', 'Patran neutral file', ['pat', 'neu', 'out', 'ntl'], b => /^2[56] +0 +0 +[1-9]\d*( +\d+){0,5}\s*\r?\n/.test(top(b, 200))),
  m('sms-2dm', 'SMS river mesh', ['2dm'], b => /^MESH2D\b/.test(top(b, 40))),
  m('adcirc', 'ADCIRC sea grid', ['14', 'grd', 'gr3'], (b, n) => { const r = top(b).split(/\r?\n/, 4); return (is(n, /\.(14|grd|gr3)$/) || is(n, /^fort/)) && ints(r[1]?.trim(), 2) && /^1\s/.test(r[2]?.trim() ?? '') && reals(r[2]?.trim(), 4); }),
  m('selafin', 'Telemac river result', ['slf', 'sel', 'srf', 'res'], b => b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 80 && b[84] === 0 && b[87] === 80 && b[91] === 8),
  m('gocad', 'GOCAD earth model', ['ts', 'so', 'pl', 'vs', 'gp', 'mx'], b => /^GOCAD\s+(TSurf|TSolid|PLine|VSet|HomogeneousGroup|HeterogeneousGroup|Group)/im.test(top(b, 400))),
  m('febio', 'FEBio model', ['feb'], b => /<febio_spec[\s>]/.test(top(b))),
  m('frd', 'CalculiX result', ['frd'], b => /^ {4}1C/.test(top(b, 10)) && /^ {4}[12][CU]/m.test(top(b, 4000))),
  m('kratos', 'Kratos model part', ['mdpa'], b => /^\s*Begin\s+(ModelPartData|Properties|Nodes|Table)\b/m.test(top(b)) && /^\s*End\s+(ModelPartData|Properties|Nodes|Table)\b/m.test(T(b))),
  m('code-aster', 'Code_Aster mesh', ['mail'], b => /^[ \t]*COOR_[23]D/m.test(T(b)) && /^[ \t]*FINSF/m.test(T(b))),
  m('tecplot', 'Tecplot data', ['dat', 'tec', 'tp', 'plt'], b => /^\s*VARIABLES\s*=/im.test(top(b, 8000)) && /^\s*ZONE\b/im.test(T(b))),
  m('tecplot-plt', 'Tecplot binary data', ['plt'], b => /^#!TDV\d/.test(top(b, 8))),
  m('openfoam', 'OpenFOAM file', ['foam'], b => /FoamFile\s*\{[^}]*\b(class|format)\b/.test(top(b, 6000)), { names: ['controlDict', 'fvSchemes', 'fvSolution', 'blockMeshDict'] }),
  m('openfoam-case', 'OpenFOAM case', ['zip'], b => b[0] === 0x50 && b[1] === 0x4b && /constant\/polyMesh\/|system\/controlDict/.test(T(b))),
  m('ensight', 'EnSight case', ['case', 'encas'], b => /^\s*FORMAT\b/m.test(top(b, 600)) && /type:\s*ensight/i.test(top(b, 900))),
] satisfies Meta[];
