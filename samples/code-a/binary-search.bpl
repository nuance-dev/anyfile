// Finds a value in a sorted array, and proves that it does.
procedure BinarySearch(a: [int]int, n: int, value: int) returns (index: int)
  requires 0 <= n;
  requires (forall i, j: int :: 0 <= i && i <= j && j < n ==> a[i] <= a[j]);
  ensures 0 <= index ==> index < n && a[index] == value;
  ensures index < 0 ==> (forall i: int :: 0 <= i && i < n ==> a[i] != value);
{
  var low, high, mid: int;
  low, high := 0, n;

  while (low < high)
    invariant 0 <= low && low <= high && high <= n;
    invariant (forall i: int ::
      0 <= i && i < n && !(low <= i && i < high) ==> a[i] != value);
  {
    mid := (low + high) div 2;
    if (a[mid] < value) {
      low := mid + 1;
    } else if (value < a[mid]) {
      high := mid;
    } else {
      index := mid;
      return;
    }
  }
  index := -1;
}
