/// @desc Walks, jumps, and lands on things
function scr_player_move() {
    var _dir = keyboard_check(vk_right) - keyboard_check(vk_left);
    hsp = _dir * walk_speed;
    vsp += grav;

    if (place_meeting(x, y + 1, obj_wall) && keyboard_check_pressed(vk_space)) {
        vsp = -jump_speed;
        audio_play_sound(snd_jump, 1, false);
    }

    // Slide up to the wall, not into it
    if (place_meeting(x + hsp, y, obj_wall)) {
        while (!place_meeting(x + sign(hsp), y, obj_wall)) x += sign(hsp);
        hsp = 0;
    }
    x += hsp;

    if (place_meeting(x, y + vsp, obj_wall)) {
        while (!place_meeting(x, y + sign(vsp), obj_wall)) y += sign(vsp);
        vsp = 0;
    }
    y += vsp;

    if (_dir != 0) image_xscale = _dir;
    sprite_index = (_dir == 0) ? spr_idle : spr_walk;
}
