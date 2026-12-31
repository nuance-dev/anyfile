load "$NCARG_ROOT/lib/ncarg/nclscripts/csm/gsn_code.ncl"
load "$NCARG_ROOT/lib/ncarg/nclscripts/csm/gsn_csm.ncl"

begin
  f    = addfile("sst.nc", "r")
  sst  = f->sst(0,:,:)              ; first month

  wks  = gsn_open_wks("png", "sst")
  gsn_define_colormap(wks, "BlAqGrYeOrRe")

  res                      = True
  res@tiMainString         = "Sea surface temperature"
  res@cnFillOn             = True
  res@cnLinesOn            = False
  res@cnLevelSelectionMode = "ManualLevels"
  res@cnMinLevelValF       = -2
  res@cnMaxLevelValF       = 32
  res@cnLevelSpacingF      = 2
  res@mpCenterLonF         = 180

  plot = gsn_csm_contour_map(wks, sst, res)
end
