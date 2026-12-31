%module geometry
%{
#include "geometry.h"
%}

%include "std_string.i"
%include "std_vector.i"

namespace std {
    %template(DoubleVector) vector<double>;
}

%exception {
    try {
        $action
    } catch (const std::exception &e) {
        SWIG_exception(SWIG_RuntimeError, e.what());
    }
}

%rename(area) polygon_area;
%feature("autodoc", "The area inside a closed outline.") polygon_area;

%typemap(in) (const double *xy, int n) {
    $1 = (double *)PyBytes_AsString($input);
    $2 = (int)(PyBytes_Size($input) / sizeof(double));
}

%include "geometry.h"
