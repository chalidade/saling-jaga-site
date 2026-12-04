// Covatom Proton: two-part case for the LoRa SOS card.
// Build guide: https://covatom.com/perangkat/proton/ (EN: https://covatom.com/en/devices/proton/)
//
// Open in OpenSCAD, press F6 (render), then File > Export > STL. Set `part` to "front" and "back" in
// turn to export the two print files, or leave "both" to see them side by side.
// Print face down (outer face on the bed), PETG or ASA, 0.2 mm layers, 4 walls, 30% gyroid, no supports.
//
// Layout (front view, origin at the card's centre, y up towards the lanyard), matching the guide:
//   top band 9 mm solid with the lanyard slot · FPC antenna under it · XIAO and Wio-SX1262 side by side ·
//   LiPo 603040 bottom left · LED, buzzer and SOS key bottom right · power switch on the right wall.

part      = "both";   // "front", "back" or "both"
gnss      = false;    // true: room for the L76K GNSS module (use thickness = 12)
thickness = gnss ? 12 : 10;

W = 56; H = 88; R = 6;         // outside, mm
wall = 1.6; floor_t = 1.4;     // wall and face thickness
band = 9;                      // solid top band that carries the lanyard slot
slot = [16, 4];                // lanyard slot
slot_y = H / 2 - 4.5;
sos = [15.5, -29];  sos_d = 15.2;  // opening for a Ø14 mm key cap
led = [15.5, -6];   led_d = 3.2;
usb = [-W / 2, 14]; usb_wh = [9.6, 4.2];     // USB-C opening on the left wall, centred on the XIAO
sw  = [W / 2, 20];   sw_wh = [9.0, 3.4];     // slide switch opening on the right wall
posts = [[-24.8, -36], [24.8, -36], [-24.8, 29], [24.8, 29]];  // merged into the walls, clear of the battery
post_d = 5.2; screw_d = 1.7;   // 1.7 for M2 straight into plastic, 3.2 for M2 heat-set inserts
lip = 0.8;                     // the back half's lip that locates the front half
$fn = 48;

half = thickness / 2;

module rr(w, h, r) { offset(r) square([w - 2 * r, h - 2 * r], center = true); }
module slot2d() { translate([0, slot_y]) rr(slot[0], slot[1], 1.9); }
module cavity2d() {
  ch = H - band - wall;
  translate([0, -H / 2 + wall + ch / 2]) rr(W - 2 * wall, ch, R - wall);
}

// One half, built face down: the outer face sits at z = 0.
module shell(front) {
  difference() {
    union() {
      difference() {
        linear_extrude(half) rr(W, H, R);
        translate([0, 0, floor_t]) linear_extrude(half) cavity2d();
      }
      // locating lip on the back half, just inside the wall line
      if (!front) translate([0, 0, half]) linear_extrude(lip) difference() {
        offset(-0.05) cavity2d_outline();
        offset(-0.85) cavity2d_outline();
      }
      for (p = posts) translate([front ? -p[0] : p[0], p[1], 0]) cylinder(d = post_d, h = half - (front ? 0.2 : 0));
    }
    // lanyard slot through everything
    translate([0, 0, -1]) linear_extrude(half + 2) slot2d();
    // front face openings (mirrored, because the front half is printed face down)
    if (front) {
      translate([-sos[0], sos[1], -1]) cylinder(d = sos_d, h = floor_t + 2);
      translate([-led[0], led[1], -1]) cylinder(d = led_d, h = floor_t + 2);
      // a shallow ring around the key, to fill with paint or print in Bond Blue
      translate([-sos[0], sos[1], -0.01]) difference() { cylinder(d = sos_d + 3.2, h = 0.4); translate([0, 0, -1]) cylinder(d = sos_d, h = 2); }
      // the name, sunk 0.4 mm into the face
      translate([0, 28, -0.01]) mirror([1, 0, 0]) linear_extrude(0.4)
        text("Covatom Proton", size = 4.2, font = "Liberation Sans:style=Bold", halign = "center", valign = "center");
    }
    // side openings, half in each shell
    sx = front ? -1 : 1;
    translate([sx * usb[0], usb[1], half]) cube([wall * 3, usb_wh[0], usb_wh[1]], center = true);
    translate([sx * sw[0], sw[1], half]) cube([wall * 3, sw_wh[0], sw_wh[1]], center = true);
    if (gnss && front) translate([14.1, 14, floor_t - 0.6]) cube([19, 19, 2], center = true); // pocket for the patch antenna
    // screws: through hole and head recess in the front, pilot hole in the back
    for (p = posts) translate([front ? -p[0] : p[0], p[1], 0]) {
      if (front) { translate([0, 0, -1]) cylinder(d = 2.4, h = half + 2); translate([0, 0, -1]) cylinder(d = 4.2, h = 1 + floor_t); }
      else translate([0, 0, floor_t]) cylinder(d = screw_d, h = half);
    }
  }
}
module cavity2d_outline() { offset(wall) cavity2d(); }

if (part == "front") shell(true);
else if (part == "back") shell(false);
else { translate([-W / 2 - 4, 0, 0]) shell(true); translate([W / 2 + 4, 0, 0]) shell(false); }
