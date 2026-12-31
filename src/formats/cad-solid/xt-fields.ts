// What each kind of node holds in schema 13006, the one newer files describe themselves against. ~ is what all curves and surfaces start with. [] is a field of any length, [n] a fixed one.
const SHAPE = 'node_id:d attributes_groups:p owner:p next:p previous:p geometric_owner:p sense:c';
const BASE: Record<number, string> = {
  10: 'highest_node_id:d attributes_groups:p attribute_chains:p list:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p type:u sub_instance:p',
  11: 'node_id:d attributes_groups:p type:u part:p transform:p assembly:p next_in_part:p prev_in_part:p next_of_part:p prev_of_part:p',
  12: 'highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p region:p edge:p vertex:p',
  13: 'node_id:d attributes_groups:p body:p next:p face:p edge:p vertex:p region:p front_face:p',
  14: 'node_id:d attributes_groups:p tolerance:f next:p previous:p loop:p shell:p surface:p sense:c next_on_surface:p previous_on_surface:p next_front:p previous_front:p front_shell:p',
  15: 'node_id:d attributes_groups:p fin:p face:p next:p',
  16: 'node_id:d attributes_groups:p tolerance:f fin:p previous:p next:p curve:p next_on_curve:p previous_on_curve:p owner:p',
  17: 'attributes_groups:p loop:p forward:p backward:p vertex:p other:p edge:p curve:p next_at_vx:p sense:c',
  18: 'node_id:d attributes_groups:p fin:p previous:p next:p point:p tolerance:f owner:p',
  19: 'node_id:d attributes_groups:p body:p next:p previous:p shell:p type:c',
  29: 'node_id:d attributes_groups:p owner:p next:p previous:p pvec:v',
  30: '~ pvec:v direction:v',
  31: '~ centre:v normal:v x_axis:v radius:f',
  32: '~ centre:v normal:v x_axis:v major_radius:f minor_radius:f',
  38: '~ surface:p[2] chart:p start:p end:p',
  40: 'base_parameter:f base_scale:f chart_count:d chordal_error:f angular_error:f parameter_error:f[2] hvec:h[]',
  41: 'type:c hvec:h[]',
  45: 'vertices:f[]',
  50: '~ pvec:v normal:v x_axis:v',
  51: '~ pvec:v axis:v radius:f x_axis:v',
  52: '~ pvec:v axis:v radius:f sin_half_angle:f cos_half_angle:f x_axis:v',
  53: '~ centre:v radius:f axis:v x_axis:v',
  54: '~ centre:v axis:v major_radius:f minor_radius:f x_axis:v',
  56: '~ blend_type:c surface:p[2] spine:p range:f[2] thumb_weight:f[2] boundary:p[2] start:p end:p',
  59: '~ boundary:n blend:p',
  60: '~ check:c true_offset:l surface:p offset:f scale:f',
  67: '~ section:p sweep:v scale:f',
  68: '~ profile:p base:v axis:v start:v end:v start_param:f end_param:f x_axis:v scale:f',
  70: 'node_id:d owner:p next:p previous:p list_type:d list_length:d block_length:d size_of_entry:d list_block:p finger_block:p finger_index:d notransmit:l',
  74: 'n_entries:d next_block:p entries:p[]',
  79: 'string:c[]',
  80: 'next:p identifier:p type_id:d actions:u[8] field_names:p legal_owners:l[14] fields:u[]',
  81: 'node_id:d definition:p owner:p next:p previous:p next_of_type:p previous_of_type:p fields:p[]',
  82: 'values:d[]',
  83: 'values:f[]',
  84: 'values:c[]',
  85: 'values:v[]',
  86: 'values:v[]',
  87: 'values:v[]',
  88: 'values:t[]',
  89: 'values:v[]',
  90: 'node_id:d attributes_groups:p owner:p next:p previous:p type:u first_member:p',
  91: 'dummy_node_id:d owning_group:p owner:p next:p previous:p next_member:p previous_member:p',
  98: 'values:w[]',
  99: 'names:p[]',
  100: 'node_id:d owner:p next:p previous:p rotation_matrix:f[9] translation_vector:v scale:f flag:d perspective_vector:v',
  101: 'assembly:p attribute:p body:p transform:p surface:p curve:p point:p alive:l attrib_def:p highest_id:d current_id:d',
  102: 'char:c[]',
  120: '~ type:c data:p tf:p internal_geom:p[]',
  121: 'geom_type:d real_array:p int_array:p',
  122: 'key:p real_array:p int_array:p',
  124: '~ nurbs:p data:p',
  125: 'original_uint:i original_vint:i extended_uint:i extended_vint:i self_int:u original_u_start:c original_u_end:c original_v_start:c original_v_end:c extended_u_start:c extended_u_end:c extended_v_start:c extended_v_end:c analytic_form_type:c swept_form_type:c spun_form_type:c blend_form_type:c analytic_form:p swept_form:p spun_form:p blend_form:p',
  126: 'u_periodic:l v_periodic:l u_degree:n v_degree:n n_u_vertices:d n_v_vertices:d u_knot_type:u v_knot_type:u n_u_knots:d n_v_knots:d rational:l u_closed:l v_closed:l surface_form:u vertex_dim:n bspline_vertices:p u_knot_mult:p v_knot_mult:p u_knots:p v_knots:p',
  127: 'mult:n[]',
  128: 'knots:f[]',
  130: '~ type:c data:p tf:p internal_geom:p[]',
  133: '~ basis_curve:p point_1:v point_2:v parm_1:f parm_2:f',
  134: '~ nurbs:p data:p',
  135: 'self_int:u analytic_form:p',
  136: 'degree:n n_vertices:d vertex_dim:n n_knots:d knot_type:u periodic:l closed:l rational:l curve_form:u bspline_vertices:p knot_mult:p knots:p',
  137: '~ surface:p b_curve:p original:p tolerance_to_original:f',
  141: 'owner:p next:p previous:p shared_geometry:p',
  163: 'axis_pt:v axis_dir:v hand:c turns:i pitch:f gap:f tol:f',
  184: 'axis_pt:v axis_dir:v point:v hand:c turns:i pitch:f tol:f',
};
export interface Field { name: string; type: string; n: number; sent: boolean }   // n: 0 one value, 1 any number, else that many
const fields = (s: string): Field[] => s.split(' ').map(f => { const [name, t] = f.split(':'), m = /\[(\d*)\]/.exec(t); return { name, type: t[0], n: m ? +(m[1] || 1) : 0, sent: true }; });
export const known = new Map<number, Field[]>(Object.entries(BASE).map(([k, s]) => [+k, fields(s.replace('~', SHAPE))]));

// Some newer files do not describe themselves. These are the kinds that changed, as later files describe them, newest first; the last is from before 13006.
const say = (l: Record<number, string>) => { const m = new Map(known); for (const [k, s] of Object.entries(l)) m.set(+k, fields(s)); return m; };
const LIST = 'node_id:d list_type:u notransmit:l owner:p next:p previous:p list_length:d block_length:d finger_index:d finger_block:p list_block:p', BLOCK = 'n_entries:d index_map_offset:d next_block:p entries:p[]', REGION = 'node_id:d attributes_groups:p body:p next:p previous:p shell:p type:c owner:p';
const MAPS = 'index_map_offset:d index_map:p node_id_index_map:p schema_embedding_map:p child:p lowest_node_id:d', HEAD = 'highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p', MID = 'key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p', END = 'region:p edge:p vertex:p';
const CROSS = { 38: SHAPE + ' surface:p[2] chart:p start:p end:p intersection_data:p', 41: 'type:c term_use:c hvec:h[]', 204: 'uv_type:u values:f[]' }, v25 = { 12: `${HEAD} ${MID} ${END} ${MAPS}`, 19: REGION, 70: LIST, 74: BLOCK, 101: 'assembly:p attribute:p body:p transform:p surface:p curve:p point:p alive:l attrib_def:p attdef_list:p highest_id:d current_id:d index_map_offset:d index_map:p schema_embedding_map:p' };
const v28 = { ...v25, ...CROSS, 12: `${HEAD} ${MID} ${END} boundary_mesh:p ${MAPS}`, 101: v25[101].replace('current_id:d', 'current_id:d mesh:p') };
const v31 = { ...v25, ...CROSS, 12: `${HEAD} mesh:p polyline:p ${MID} boundary_mesh:p boundary_polyline:p ${END} ${MAPS} mesh_offset_data:p`, 101: 'assembly:p attribute:p body:p transform:p surface:p curve:p point:p mesh:p polyline:p alive:l attrib_def:p attdef_list:p highest_id:d current_id:d index_map_offset:d index_map:p schema_embedding_map:p mesh_offset_data:p' };
export const variants = (version: number) => version > 13 ? [say(v31), say(v28), say({ ...v25, ...CROSS }), say(v25), known] : [known, say({ 12: `${HEAD} ${MID.replace(' nom_geom_state:u', '')} ${END}` })];
