!> Heat spreading through a plate.
module plate_mod
  implicit none
  private
  public :: plate, step

  type :: plate
    real, allocatable :: t(:, :)
    real :: diffusivity = 0.2
  end type plate

contains

  pure function step(p) result(q)
    type(plate), intent(in) :: p
    type(plate) :: q
    integer :: i, j

    q = p
    do concurrent (i = 2:size(p%t, 1) - 1, j = 2:size(p%t, 2) - 1)
      q%t(i, j) = p%t(i, j) + p%diffusivity * &
          (p%t(i-1, j) + p%t(i+1, j) + p%t(i, j-1) + p%t(i, j+1) - 4 * p%t(i, j))
    end do
  end function step

end module plate_mod

program heat
  use plate_mod
  implicit none
  type(plate) :: p
  integer :: n

  allocate (p%t(64, 64), source=20.0)
  p%t(1, :) = 100.0

  do n = 1, 500
    p = step(p)
    if (mod(n, 100) == 0) print '(a, i4, a, f7.2)', 'step', n, '  middle', p%t(32, 32)
  end do
end program heat
