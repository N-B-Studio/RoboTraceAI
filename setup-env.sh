
#!/usr/bin/env bash

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

source /opt/ros/jazzy/setup.bash

source "$PROJECT_ROOT/services/data-engine/.venv/bin/activate"

export ROS_DOMAIN_ID=0
export RMW_IMPLEMENTATION=rmw_fastrtps_cpp

unset ROS_LOCALHOST_ONLY
unset ROS_STATIC_PEERS

export ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST

echo "=============================="
echo "RoboTrace Environment Ready"
echo "=============================="
echo "Python: $(python --version)"
echo "ROS: $ROS_DISTRO"
echo "Domain: $ROS_DOMAIN_ID"
echo "RMW: $RMW_IMPLEMENTATION"
echo "Discovery: $ROS_AUTOMATIC_DISCOVERY_RANGE"
